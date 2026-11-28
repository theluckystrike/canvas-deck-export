import type { CanvasBounds, CanvasData, CanvasEdge, CanvasGroupNode, CanvasNode, CanvasSide } from './canvas-types';
import { computeBounds, fileNodeKey, nodeTitle, resolveCanvasColor, truncateCodePoints } from './canvas-types';

export type ExportTheme = 'light' | 'dark';
export type TilePaperSize = 'a4' | 'letter';
export type TileOrientation = 'landscape' | 'portrait';

export interface SvgRenderOptions {
	theme: ExportTheme;
	padding?: number;
	title?: string;
	resolvedFiles?: Readonly<Record<string, string>>;
	viewBoxOverride?: CanvasBounds;
	idPrefix?: string;
}

export interface TileOptions {
	paperSize: TilePaperSize;
	orientation: TileOrientation;
	columns: number;
	overlapRatio?: number;
}

export interface PosterTile {
	index: number;
	row: number;
	col: number;
	totalRows: number;
	totalCols: number;
	bounds: CanvasBounds;
}

export interface TiledPrintOptions extends SvgRenderOptions, TileOptions {
	brandHeader?: string;
	brandFooter?: string;
}

interface ThemePalette {
	bg: string;
	groupBg: string;
	groupBorder: string;
	cardBg: string;
	cardBorder: string;
	text: string;
	muted: string;
	edge: string;
	badgeBg: string;
}

const PALETTES: Record<ExportTheme, ThemePalette> = {
	light: {
		bg: '#f8fafc',
		groupBg: '#f1f5f9',
		groupBorder: '#cbd5e1',
		cardBg: '#fff',
		cardBorder: '#94a3b8',
		text: '#0f172a',
		muted: '#475569',
		edge: '#64748b',
		badgeBg: '#e2e8f0',
	},
	dark: {
		bg: '#0f172a',
		groupBg: '#1e293b',
		groupBorder: '#475569',
		cardBg: '#1e293b',
		cardBorder: '#64748b',
		text: '#f8fafc',
		muted: '#cbd5e1',
		edge: '#94a3b8',
		badgeBg: '#334155',
	},
};

/** Strips characters illegal in XML 1.0 and escapes XML/HTML special characters safely. */
export function escapeXml(value: string): string {
	let cleaned = '';
	for (const ch of value) {
		const cp = ch.codePointAt(0) ?? 0;
		const validXml =
			cp === 0x09 ||
			cp === 0x0a ||
			cp === 0x0d ||
			(cp >= 0x20 && cp <= 0xd7ff) ||
			(cp >= 0xe000 && cp <= 0xfffd) ||
			(cp >= 0x10000 && cp <= 0x10ffff);
		if (validXml) cleaned += ch;
	}
	return cleaned
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/** Deterministic code-point-safe word-wrapper for SVG text blocks. */
export function wrapSvgText(text: string, maxChars: number, maxLines: number): string[] {
	const limit = Math.max(8, maxChars);
	const cap = Math.max(1, maxLines);
	const rawLines = text.replace(/\r\n/g, '\n').split('\n');
	const out: string[] = [];

	for (const rawLine of rawLines) {
		if (out.length >= cap) break;
		const trimmed = rawLine.trim();
		if (trimmed.length === 0) {
			if (out.length > 0 && out[out.length - 1] !== '') out.push('');
			continue;
		}
		const words = trimmed.split(/\s+/);
		let current = '';
		let currentLen = 0;
		for (const word of words) {
			if (out.length >= cap) break;
			const wordLen = [...word].length;
			if (currentLen === 0) {
				current = truncateCodePoints(word, limit);
				currentLen = [...current].length;
			} else if (currentLen + 1 + wordLen <= limit) {
				current = `${current} ${word}`;
				currentLen += 1 + wordLen;
			} else {
				out.push(current);
				current = truncateCodePoints(word, limit);
				currentLen = [...current].length;
			}
		}
		if (currentLen > 0 && out.length < cap) {
			out.push(current);
		}
	}

	return out.slice(0, cap);
}

function anchorPoint(node: CanvasNode, side: CanvasSide | undefined, other: CanvasNode): { x: number; y: number; side: CanvasSide } {
	let resolved: CanvasSide;
	if (side) {
		resolved = side;
	} else {
		const dx = other.x + other.width / 2 - (node.x + node.width / 2);
		const dy = other.y + other.height / 2 - (node.y + node.height / 2);
		if (Math.abs(dx) >= Math.abs(dy)) {
			resolved = dx >= 0 ? 'right' : 'left';
		} else {
			resolved = dy >= 0 ? 'bottom' : 'top';
		}
	}
	if (resolved === 'top') return { x: node.x + node.width / 2, y: node.y, side: resolved };
	if (resolved === 'bottom') return { x: node.x + node.width / 2, y: node.y + node.height, side: resolved };
	if (resolved === 'left') return { x: node.x, y: node.y + node.height / 2, side: resolved };
	return { x: node.x + node.width, y: node.y + node.height / 2, side: resolved };
}

function controlOffset(side: CanvasSide, dist: number): { dx: number; dy: number } {
	const d = Math.max(32, Math.min(180, dist * 0.4));
	if (side === 'top') return { dx: 0, dy: -d };
	if (side === 'bottom') return { dx: 0, dy: d };
	if (side === 'left') return { dx: -d, dy: 0 };
	return { dx: d, dy: 0 };
}

function renderGroupSvg(group: CanvasGroupNode, palette: ThemePalette): string {
	const stroke = resolveCanvasColor(group.color, palette.groupBorder);
	const label = escapeXml(group.label?.trim() || 'Group');
	return [
		`<g class="cde-group" data-node-id="${escapeXml(group.id)}">`,
		`<rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}" rx="12" ry="12" fill="${palette.groupBg}" fill-opacity="0.72" stroke="${stroke}" stroke-width="2" stroke-dasharray="8 4" />`,
		`<text x="${group.x + 14}" y="${group.y - 10}" fill="${palette.text}" font-family="system-ui, -apple-system, sans-serif" font-size="15" font-weight="600">${label}</text>`,
		`</g>`,
	].join('');
}

function stripFrontmatter(text: string): string {
	const normalized = text.replace(/\r\n/g, '\n');
	if (!normalized.startsWith('---\n')) return normalized;
	const end = normalized.indexOf('\n---\n', 4);
	if (end >= 0) return normalized.slice(end + 5);
	if (normalized.endsWith('\n---')) return '';
	return normalized;
}

function renderNodeSvg(node: CanvasNode, palette: ThemePalette, resolvedFiles?: Readonly<Record<string, string>>): string {
	if (node.type === 'group') return '';
	const stroke = resolveCanvasColor(node.color, palette.cardBorder);
	const padX = 14;
	const padY = 18;
	const maxChars = Math.max(12, Math.floor((node.width - padX * 2) / 7.5));
	const maxLines = Math.max(1, Math.floor((node.height - padY * 2) / 18));

	let badge = '';
	let body = '';
	if (node.type === 'text') {
		body = node.text.trim() || 'Empty card';
	} else if (node.type === 'file') {
		badge = 'NOTE';
		const rawExpanded = resolvedFiles?.[fileNodeKey(node.file, node.subpath)];
		const expanded = rawExpanded ? stripFrontmatter(rawExpanded).trim() : '';
		body = expanded ? `${nodeTitle(node)}\n${expanded}` : nodeTitle(node);
	} else {
		badge = 'LINK';
		body = node.url || 'Link';
	}

	const lines = wrapSvgText(body, maxChars, badge ? Math.max(1, maxLines - 1) : maxLines);
	const startY = node.y + padY + (badge ? 22 : 10);
	const tspans = lines
		.map((line, i) => `<tspan x="${node.x + padX}" y="${startY + i * 18}">${escapeXml(line)}</tspan>`)
		.join('');

	const badgeSvg = badge
		? `<rect x="${node.x + padX}" y="${node.y + 10}" width="44" height="16" rx="4" fill="${palette.badgeBg}" /><text x="${node.x + padX + 6}" y="${node.y + 22}" fill="${palette.muted}" font-family="system-ui, -apple-system, sans-serif" font-size="10" font-weight="700">${badge}</text>`
		: '';

	return [
		`<g class="cde-node" data-node-id="${escapeXml(node.id)}">`,
		`<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="8" ry="8" fill="${palette.cardBg}" stroke="${stroke}" stroke-width="2" />`,
		badgeSvg,
		`<text fill="${palette.text}" font-family="system-ui, -apple-system, sans-serif" font-size="13">${tspans}</text>`,
		`</g>`,
	].join('');
}

function renderEdgeSvg(
	edge: CanvasEdge,
	byId: ReadonlyMap<string, CanvasNode>,
	palette: ThemePalette,
	markerForColor: (stroke: string) => string,
): string {
	const from = byId.get(edge.fromNode);
	const to = byId.get(edge.toNode);
	if (!from || !to) return '';

	const p1 = anchorPoint(from, edge.fromSide, to);
	const p2 = anchorPoint(to, edge.toSide, from);
	const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
	const c1 = controlOffset(p1.side, dist);
	const c2 = controlOffset(p2.side, dist);
	const cp1x = p1.x + c1.dx;
	const cp1y = p1.y + c1.dy;
	const cp2x = p2.x + c2.dx;
	const cp2y = p2.y + c2.dy;
	const stroke = resolveCanvasColor(edge.color, palette.edge);
	const markerId = markerForColor(stroke);
	const markerEnd = edge.toEnd === 'none' ? '' : ` marker-end="url(#${markerId})"`;
	const markerStart = edge.fromEnd === 'arrow' ? ` marker-start="url(#${markerId})"` : '';

	const d = `M ${p1.x} ${p1.y} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
	const midX = 0.125 * p1.x + 0.375 * cp1x + 0.375 * cp2x + 0.125 * p2.x;
	const midY = 0.125 * p1.y + 0.375 * cp1y + 0.375 * cp2y + 0.125 * p2.y;
	const labelText = edge.label ? truncateCodePoints(edge.label, 32) : '';
	const labelChars = [...labelText].length;
	const labelSvg = labelText
		? `<rect x="${midX - Math.min(110, labelChars * 4 + 12)}" y="${midY - 12}" width="${Math.min(220, labelChars * 8 + 24)}" height="22" rx="6" fill="${palette.cardBg}" stroke="${stroke}" stroke-width="1" /><text x="${midX}" y="${midY + 3}" text-anchor="middle" fill="${palette.text}" font-family="system-ui, -apple-system, sans-serif" font-size="11">${escapeXml(labelText)}</text>`
		: '';

	return `<g class="cde-edge"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="2"${markerStart}${markerEnd} />${labelSvg}</g>`;
}

/** Renders a canvas board into a standalone, 100% local vector SVG string. */
export function renderCanvasSvg(data: CanvasData, options: SvgRenderOptions): string {
	const palette = PALETTES[options.theme];
	const bounds = options.viewBoxOverride ?? computeBounds(data.nodes, options.padding ?? 48);
	const byId = new Map<string, CanvasNode>(data.nodes.map((n) => [n.id, n]));
	// Draw larger outer groups first so nested child groups remain visible on top.
	const groups = data.nodes
		.filter((n): n is CanvasGroupNode => n.type === 'group')
		.sort((a, b) => b.width * b.height - a.width * a.height);
	const contentNodes = data.nodes.filter((n) => n.type !== 'group');
	const titleTag = options.title ? `<title>${escapeXml(options.title)}</title>` : '';
	const prefix = (options.idPrefix ?? 'cde').replace(/[^a-zA-Z0-9_-]/g, '');
	const baseMarkerId = `${prefix || 'cde'}-arrow`;
	const colorMarkers = new Map<string, string>([[palette.edge, baseMarkerId]]);
	const markerForColor = (stroke: string): string => {
		const existing = colorMarkers.get(stroke);
		if (existing) return existing;
		const id = `${baseMarkerId}-c${colorMarkers.size}`;
		colorMarkers.set(stroke, id);
		return id;
	};

	const edgesSvg = data.edges.map((e) => renderEdgeSvg(e, byId, palette, markerForColor));
	const defsSvg = [...colorMarkers.entries()]
		.map(
			([color, id]) =>
				`<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${color}" /></marker>`,
		)
		.join('');

	const bodyParts: string[] = [
		`<rect x="${bounds.minX}" y="${bounds.minY}" width="${bounds.width}" height="${bounds.height}" fill="${palette.bg}" />`,
		...groups.map((g) => renderGroupSvg(g, palette)),
		...edgesSvg,
		...contentNodes.map((n) => renderNodeSvg(n, palette, options.resolvedFiles)),
	];

	return [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}" width="${Math.round(bounds.width)}" height="${Math.round(bounds.height)}" preserveAspectRatio="xMidYMid meet">`,
		titleTag,
		`<defs>${defsSvg}</defs>`,
		...bodyParts,
		`</svg>`,
	].join('');
}

export const MAX_POSTER_TILES = 64;

export interface PosterTilePlan {
	tiles: PosterTile[];
	truncated: boolean;
}

/** Splits a canvas bounding box into an ordered grid of vector print tiles, capped safely at MAX_POSTER_TILES. */
export function computePosterTilePlan(bounds: CanvasBounds, options: TileOptions): PosterTilePlan {
	let cols = Math.max(1, Math.min(6, Math.round(options.columns)));
	const overlap = Math.max(0, Math.min(0.2, options.overlapRatio ?? 0.04));

	// Physical sheet dimensions in mm: A4 (210x297) or US Letter (215.9x279.4).
	const sheetW = options.paperSize === 'letter' ? 215.9 : 210;
	const sheetH = options.paperSize === 'letter' ? 279.4 : 297;
	const pageW = options.orientation === 'landscape' ? sheetH : sheetW;
	const pageH = options.orientation === 'landscape' ? sheetW : sheetH;
	// Subtract 8mm @page margins on all sides plus 16mm for header/footer bars so each tile fits one page.
	const printableW = Math.max(40, pageW - 16);
	const printableH = Math.max(40, pageH - 32);
	const pageAspect = printableW / printableH;

	let tileStepW = bounds.width / cols;
	let tileStepH = tileStepW / pageAspect;
	let rows = Math.max(1, Math.ceil(bounds.height / tileStepH));
	while (rows * cols > MAX_POSTER_TILES && cols > 1) {
		cols--;
		tileStepW = bounds.width / cols;
		tileStepH = tileStepW / pageAspect;
		rows = Math.max(1, Math.ceil(bounds.height / tileStepH));
	}
	const maxRows = Math.max(1, Math.floor(MAX_POSTER_TILES / cols));
	const truncated = rows > maxRows;
	if (truncated) rows = maxRows;

	const padX = tileStepW * overlap;
	const padY = tileStepH * overlap;

	const tiles: PosterTile[] = [];
	let index = 1;
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const minX = bounds.minX + c * tileStepW - padX;
			const minY = bounds.minY + r * tileStepH - padY;
			const width = tileStepW + padX * 2;
			const height = tileStepH + padY * 2;
			tiles.push({
				index,
				row: r + 1,
				col: c + 1,
				totalRows: rows,
				totalCols: cols,
				bounds: {
					minX,
					minY,
					maxX: minX + width,
					maxY: minY + height,
					width,
					height,
				},
			});
			index++;
		}
	}
	return { tiles, truncated };
}

/** Splits a canvas bounding box into an ordered grid of vector print tiles. */
export function computePosterTiles(bounds: CanvasBounds, options: TileOptions): PosterTile[] {
	return computePosterTilePlan(bounds, options).tiles;
}

function rectsOverlap(aMinX: number, aMinY: number, aMaxX: number, aMaxY: number, b: CanvasBounds, margin = 40): boolean {
	return aMaxX >= b.minX - margin && aMinX <= b.maxX + margin && aMaxY >= b.minY - margin && aMinY <= b.maxY + margin;
}

function sliceCanvasForTile(data: CanvasData, tileBounds: CanvasBounds): CanvasData {
	const byId = new Map<string, CanvasNode>(data.nodes.map((n) => [n.id, n]));
	const keptIds = new Set<string>();
	for (const n of data.nodes) {
		if (rectsOverlap(n.x, n.y, n.x + n.width, n.y + n.height, tileBounds, 40)) {
			keptIds.add(n.id);
		}
	}
	const edges: CanvasEdge[] = [];
	for (const e of data.edges) {
		const from = byId.get(e.fromNode);
		const to = byId.get(e.toNode);
		if (!from || !to) continue;
		const eMinX = Math.min(from.x, to.x);
		const eMinY = Math.min(from.y, to.y);
		const eMaxX = Math.max(from.x + from.width, to.x + to.width);
		const eMaxY = Math.max(from.y + from.height, to.y + to.height);
		if (keptIds.has(e.fromNode) || keptIds.has(e.toNode) || rectsOverlap(eMinX, eMinY, eMaxX, eMaxY, tileBounds, 40)) {
			keptIds.add(e.fromNode);
			keptIds.add(e.toNode);
			edges.push(e);
		}
	}
	return {
		nodes: data.nodes.filter((n) => keptIds.has(n.id)),
		edges,
	};
}

/** Renders a Pro multi-page vector tiled print HTML/PDF document with @page rules and per-tile SVG culling. */
export function renderTiledPrintHtml(data: CanvasData, options: TiledPrintOptions): string {
	const fullBounds = computeBounds(data.nodes, options.padding ?? 48);
	const { tiles } = computePosterTilePlan(fullBounds, options);
	const title = escapeXml(options.title?.trim() || 'Canvas Poster');
	const pageRule = `${options.paperSize === 'letter' ? 'letter' : 'A4'} ${options.orientation}`;
	const header = options.brandHeader?.trim() ? escapeXml(options.brandHeader.trim()) : '';
	const footer = options.brandFooter?.trim() ? escapeXml(options.brandFooter.trim()) : '';

	const pagesHtml = tiles
		.map((tile) => {
			const tileData = sliceCanvasForTile(data, tile.bounds);
			const svg = renderCanvasSvg(tileData, { ...options, viewBoxOverride: tile.bounds, idPrefix: `cde-t${tile.index}` });
			const tileLabel = `Tile R${tile.row}C${tile.col} (${tile.index}/${tiles.length})`;
			return [
				`<section class="tile-page" data-row="${tile.row}" data-col="${tile.col}">`,
				`<header class="tile-bar"><span>${header || title}</span><span>${tileLabel}</span></header>`,
				`<div class="tile-stage">${svg}</div>`,
				`<footer class="tile-bar"><span>${footer}</span><span>${tile.index} / ${tiles.length}</span></footer>`,
				`</section>`,
			].join('');
		})
		.join('\n');

	return [
		'<!DOCTYPE html>',
		'<html lang="en">',
		'<head>',
		'<meta charset="utf-8" />',
		`<title>${title} - Tiled Print</title>`,
		'<style>',
		`@page { size: ${pageRule}; margin: 8mm; }`,
		'html, body { margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; background: #e2e8f0; color: #0f172a; }',
		'.toolbar { position: sticky; top: 0; z-index: 10; display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; background: #0f172a; color: #f8fafc; }',
		'.toolbar button { background: #3b82f6; color: #fff; border: 0; border-radius: 6px; padding: 6px 12px; font-weight: 600; cursor: pointer; }',
		'.tile-page { box-sizing: border-box; display: flex; flex-direction: column; background: #fff; margin: 16px auto; padding: 12px; width: min(96vw, 1100px); border: 1px dashed #94a3b8; page-break-after: always; break-after: page; }',
		'.tile-page:last-child { page-break-after: auto; break-after: auto; }',
		'.tile-bar { flex: 0 0 auto; display: flex; justify-content: space-between; font-size: 12px; color: #475569; margin: 4px 0; }',
		'.tile-stage { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }',
		'.tile-stage svg { display: block; width: 100%; height: 100%; max-width: 100%; max-height: 100%; }',
		'@media print { body { background: #fff; } .toolbar { display: none; } .tile-page { margin: 0; width: 100%; height: 100vh; max-height: 100vh; border: 0; padding: 0; overflow: hidden; break-inside: avoid; } }',
		'</style>',
		'</head>',
		'<body>',
		`<div class="toolbar"><span>${title} (${tiles.length} vector tiles)</span><button type="button" id="cde-tile-print">Print / PDF</button></div>`,
		pagesHtml,
		'<script>(function(){var btn=document.getElementById("cde-tile-print");if(btn)btn.addEventListener("click",function(){window.print();});document.addEventListener("keydown",function(e){if(e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==="p"||e.key==="P"){window.print();}});})();</script>',
		'</body>',
		'</html>',
	].join('\n');
}

/** Rasterizes a standalone SVG string to PNG bytes locally using browser Canvas2D. */
export async function svgToPngBytes(svg: string, width: number, height: number, scale = 2): Promise<Uint8Array> {
	const maxDim = 3840;
	const maxPixels = 12_000_000;
	const safeW = Math.max(1, Math.round(width));
	const safeH = Math.max(1, Math.round(height));
	const areaFactor = Math.sqrt(maxPixels / (safeW * safeH));
	const factor = Math.min(Math.max(1, scale), maxDim / safeW, maxDim / safeH, areaFactor);
	const outW = Math.max(1, Math.round(safeW * factor));
	const outH = Math.max(1, Math.round(safeH * factor));

	const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	const img = await new Promise<HTMLImageElement>((resolve, reject) => {
		const el = new Image();
		el.onload = () => resolve(el);
		el.onerror = () => reject(new Error('Failed to load SVG into image renderer.'));
		el.src = dataUrl;
	});
	const canvas = createEl('canvas');
	canvas.width = outW;
	canvas.height = outH;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas 2D context is not available.');
	ctx.drawImage(img, 0, 0, outW, outH);
	const pngBlob = await new Promise<Blob>((resolve, reject) => {
		canvas.toBlob((b) => {
			if (b) resolve(b);
			else reject(new Error('Failed to encode PNG image.'));
		}, 'image/png');
	});
	const buf = await pngBlob.arrayBuffer();
	return new Uint8Array(buf);
}
