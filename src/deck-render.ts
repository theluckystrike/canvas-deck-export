import type { CanvasData, CanvasNode } from './canvas-types';
import { computeBounds, fileNodeKey, nodeTitle, resolveCanvasColor } from './canvas-types';
import { extractSlideFrames, type OutlineOrderMode, type SlideFrame } from './order';
import { escapeXml, renderCanvasSvg, type ExportTheme } from './svg-render';

export type SlideLayout = 'hybrid' | 'cards' | 'diagram';

export interface DeckRenderOptions {
	title: string;
	orderMode: OutlineOrderMode;
	theme: ExportTheme;
	slideLayout: SlideLayout;
	includeUnframed: boolean;
	expandEmbeddedNotes: boolean;
	brandHeader?: string;
	brandFooter?: string;
	resolvedFiles?: Readonly<Record<string, string>>;
}

function renderInlineMarkdown(raw: string): string {
	const codeTokens: string[] = [];
	const escaped = escapeXml(raw).replace(/`([^`]+)`/g, (_match, code: string) => {
		const idx = codeTokens.push(`<code>${code}</code>`) - 1;
		return `@@CDECODE${idx}@@`;
	});
	const withLinks = escaped.replace(
		/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi,
		(_match, label: string, url: string) => `<a href="${url}" rel="noopener noreferrer">${label}</a>`,
	);
	const formatted = withLinks
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/\*([^*]+)\*/g, '<em>$1</em>');
	return formatted.replace(/@@CDECODE(\d+)@@/g, (_match, idx: string) => codeTokens[Number(idx)] ?? '');
}

function stripFrontmatter(markdown: string): string {
	const cleaned = markdown.startsWith('\uFEFF') ? markdown.slice(1) : markdown;
	const normalized = cleaned.replace(/\r\n/g, '\n');
	const match = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(normalized);
	if (match) return normalized.slice(match[0].length);
	const emptyMatch = /^---[ \t]*\n---[ \t]*(?:\n|$)/.exec(normalized);
	if (emptyMatch) return normalized.slice(emptyMatch[0].length);
	return normalized;
}

/** Converts simple Markdown note content to safe escaped HTML blocks (no raw HTML passthrough). */
export function renderSafeMarkdownHtml(markdown: string): string {
	const lines = stripFrontmatter(markdown).split('\n');
	const out: string[] = [];
	let listTag: 'ul' | 'ol' | null = null;
	let codeFenceChar: '`' | '~' | null = null;
	let codeLines: string[] = [];

	const closeList = () => {
		if (listTag) {
			out.push(`</${listTag}>`);
			listTag = null;
		}
	};

	for (const line of lines) {
		const trimmed = line.trim();
		const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
		if (fenceMatch) {
			const char = fenceMatch[1]![0] as '`' | '~';
			if (!codeFenceChar) {
				closeList();
				codeFenceChar = char;
				continue;
			}
			if (char === codeFenceChar) {
				out.push(`<pre><code>${escapeXml(codeLines.join('\n'))}</code></pre>`);
				codeLines = [];
				codeFenceChar = null;
				continue;
			}
		}
		if (codeFenceChar) {
			codeLines.push(line);
			continue;
		}
		if (trimmed.length === 0) {
			closeList();
			continue;
		}
		const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
		if (headingMatch) {
			closeList();
			const level = Math.min(6, (headingMatch[1]?.length ?? 2) + 1);
			out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2] ?? '')}</h${level}>`);
			continue;
		}
		const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
		if (ulMatch) {
			if (listTag !== 'ul') {
				closeList();
				out.push('<ul>');
				listTag = 'ul';
			}
			out.push(`<li>${renderInlineMarkdown(ulMatch[1] ?? '')}</li>`);
			continue;
		}
		const olMatch = /^\d+[.)]\s+(.+)$/.exec(trimmed);
		if (olMatch) {
			if (listTag !== 'ol') {
				closeList();
				out.push('<ol>');
				listTag = 'ol';
			}
			out.push(`<li>${renderInlineMarkdown(olMatch[1] ?? '')}</li>`);
			continue;
		}
		closeList();
		out.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
	}

	if (codeFenceChar) {
		out.push(`<pre><code>${escapeXml(codeLines.join('\n'))}</code></pre>`);
	}
	closeList();
	return out.join('\n');
}

function renderCardHtml(node: CanvasNode, options: DeckRenderOptions): string {
	const accent = resolveCanvasColor(node.color, '#64748b');
	if (node.type === 'text') {
		return `<article class="slide-card" style="border-left: 4px solid ${accent}">${renderSafeMarkdownHtml(node.text || 'Empty card')}</article>`;
	}
	if (node.type === 'file') {
		const heading = escapeXml(nodeTitle(node));
		const expanded = options.expandEmbeddedNotes ? options.resolvedFiles?.[fileNodeKey(node.file, node.subpath)] : undefined;
		const body = expanded
			? `<div class="note-embed">${renderSafeMarkdownHtml(expanded)}</div>`
			: `<p class="muted">Linked note: ${escapeXml(node.file)}</p>`;
		return `<article class="slide-card" style="border-left: 4px solid ${accent}"><div class="card-kicker">NOTE</div><h3>${heading}</h3>${body}</article>`;
	}
	if (node.type === 'link') {
		const safeHref = /^https?:\/\//i.test(node.url) ? escapeXml(node.url) : '';
		const linkHtml = safeHref
			? `<a href="${safeHref}" rel="noopener noreferrer">${escapeXml(node.url)}</a>`
			: `<span>${escapeXml(node.url)}</span>`;
		return `<article class="slide-card" style="border-left: 4px solid ${accent}"><div class="card-kicker">LINK</div><p>${linkHtml}</p></article>`;
	}
	return '';
}

function renderSlideSection(frame: SlideFrame, index: number, total: number, options: DeckRenderOptions): string {
	const headerText = options.brandHeader?.trim() ? escapeXml(options.brandHeader.trim()) : escapeXml(options.title);
	const footerText = options.brandFooter?.trim() ? escapeXml(options.brandFooter.trim()) : 'Canvas Deck Export';

	const diagramData: CanvasData = {
		nodes: frame.group ? [frame.group, ...frame.nodes] : frame.nodes,
		edges: frame.edges,
	};
	const diagramBounds = computeBounds(diagramData.nodes, 36);

	const diagramHtml = options.slideLayout === 'cards'
		? ''
		: `<div class="slide-diagram">${renderCanvasSvg(diagramData, {
			theme: options.theme,
			viewBoxOverride: diagramBounds,
			resolvedFiles: options.expandEmbeddedNotes ? options.resolvedFiles : undefined,
			idPrefix: `cde-s${index}`,
		})}</div>`;

	const cardsHtml = options.slideLayout === 'diagram'
		? ''
		: `<div class="slide-cards">${frame.nodes.map((n) => renderCardHtml(n, options)).join('\n')}</div>`;

	const bodyClass = options.slideLayout === 'hybrid' ? 'slide-body slide-body-hybrid' : 'slide-body';
	return [
		`<section class="slide${index === 0 ? ' is-active' : ''}" data-slide-index="${index}" aria-label="Slide ${index + 1} of ${total}">`,
		`<header class="slide-header"><span>${headerText}</span><span>${index + 1} / ${total}</span></header>`,
		`<h2 class="slide-title">${escapeXml(frame.title)}</h2>`,
		`<div class="${bodyClass}">${diagramHtml}${cardsHtml}</div>`,
		`<footer class="slide-footer"><span>${footerText}</span><span>${escapeXml(frame.title)}</span></footer>`,
		`</section>`,
	].join('\n');
}

/** Renders a Pro self-contained HTML + print-ready PDF slide deck with keyboard navigation. */
export function renderSlideDeckHtml(data: CanvasData, options: DeckRenderOptions): string {
	const frames = extractSlideFrames(data, options.orderMode, options.includeUnframed);
	const safeTitle = escapeXml(options.title.trim() || 'Canvas Slide Deck');
	const isDark = options.theme === 'dark';

	const slidesHtml = frames.length > 0
		? frames.map((frame, i) => renderSlideSection(frame, i, frames.length, options)).join('\n')
		: `<section class="slide is-active" data-slide-index="0"><h2 class="slide-title">${safeTitle}</h2><p class="muted">This canvas has no nodes to display.</p></section>`;

	const bg = isDark ? '#0b1120' : '#f1f5f9';
	const surface = isDark ? '#1e293b' : '#fff';
	const cardBg = isDark ? '#0f172a' : '#f8fafc';
	const text = isDark ? '#f8fafc' : '#0f172a';
	const muted = isDark ? '#94a3b8' : '#475569';
	const border = isDark ? '#334155' : '#cbd5e1';

	return [
		'<!DOCTYPE html>',
		'<html lang="en">',
		'<head>',
		'<meta charset="utf-8" />',
		'<meta name="viewport" content="width=device-width, initial-scale=1" />',
		`<title>${safeTitle}</title>`,
		'<style>',
		'@page { size: landscape; margin: 10mm; }',
		`html, body { margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; background: ${bg}; color: ${text}; }`,
		'.deck-nav { position: sticky; top: 0; z-index: 20; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 18px; background: #0f172a; color: #f8fafc; font-size: 13px; }',
		'.deck-nav-buttons { display: flex; gap: 8px; align-items: center; }',
		'.deck-nav button { background: #334155; color: #fff; border: 0; border-radius: 6px; padding: 6px 10px; cursor: pointer; font-weight: 600; }',
		'.deck-nav button.primary { background: #2563eb; }',
		'.deck-stage { max-width: 1180px; margin: 20px auto; padding: 0 16px 32px; }',
		`.slide { display: none; flex-direction: column; min-height: 78vh; background: ${surface}; border: 1px solid ${border}; border-radius: 12px; padding: 24px 28px; box-sizing: border-box; }`,
		'.slide.is-active { display: flex; }',
		'body.grid-mode .deck-stage { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(460px, 100%), 1fr)); gap: 16px; }',
		'body.grid-mode .slide { display: flex; min-height: 360px; cursor: pointer; }',
		'body.grid-mode .slide:hover { outline: 2px solid #2563eb; }',
		`.slide-header, .slide-footer { display: flex; justify-content: space-between; font-size: 12px; color: ${muted}; }`,
		`.slide-header { border-bottom: 1px solid ${border}; padding-bottom: 8px; margin-bottom: 14px; }`,
		`.slide-footer { border-top: 1px solid ${border}; padding-top: 8px; margin-top: auto; }`,
		'.slide-title { margin: 0 0 16px; font-size: 26px; line-height: 1.2; }',
		'.slide-body { display: grid; gap: 16px; margin-bottom: 18px; }',
		'.slide-body-hybrid { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; }',
		'.slide-diagram svg { display: block; width: 100%; height: auto; border-radius: 8px; }',
		'.slide-cards { display: grid; gap: 12px; }',
		`.slide-card { background: ${cardBg}; border: 1px solid ${border}; border-radius: 8px; padding: 12px 14px; }`,
		`.slide-card a { color: ${isDark ? '#60a5fa' : '#2563eb'}; text-decoration: underline; word-break: break-all; }`,
		`.slide-card h3 { margin: 0 0 6px; font-size: 16px; }`,
		'.slide-card p { margin: 4px 0; line-height: 1.45; }',
		'.slide-card pre { overflow-x: auto; padding: 8px; border-radius: 6px; background: rgba(15, 23, 42, 0.08); }',
		`.card-kicker { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; color: ${muted}; margin-bottom: 4px; }`,
		`.muted { color: ${muted}; }`,
		'@media (max-width: 820px) { .slide-body-hybrid { grid-template-columns: 1fr; } }',
		'@media print { .deck-nav { display: none; } body { background: #fff !important; color: #0f172a !important; } .deck-stage { max-width: none; margin: 0; padding: 0; display: block !important; } .slide { display: flex !important; min-height: 92vh; background: #fff !important; color: #0f172a !important; border: 0; border-radius: 0; page-break-after: always; break-after: page; } .slide:last-child { page-break-after: auto; break-after: auto; } .slide-card { background: #f8fafc !important; color: #0f172a !important; border-color: #cbd5e1 !important; } .slide-card a { color: #1d4ed8 !important; } .slide-header, .slide-footer, .card-kicker, .muted { color: #475569 !important; border-color: #cbd5e1 !important; } }',
		'</style>',
		'</head>',
		'<body>',
		`<nav class="deck-nav" aria-label="Slide controls">`,
		`<span><strong>${safeTitle}</strong> &middot; <span id="cde-counter">1 / ${Math.max(1, frames.length)}</span></span>`,
		'<div class="deck-nav-buttons">',
		'<button type="button" id="cde-prev">Previous</button>',
		'<button type="button" id="cde-next">Next</button>',
		'<button type="button" id="cde-grid">Overview (G)</button>',
		'<button type="button" class="primary" id="cde-print">Print / PDF</button>',
		'</div>',
		'</nav>',
		`<main class="deck-stage">${slidesHtml}</main>`,
		'<script>',
		'(function(){',
		'var slides=Array.prototype.slice.call(document.querySelectorAll(".slide"));',
		'var idx=0;',
		'var counter=document.getElementById("cde-counter");',
		'function show(n){if(!slides.length)return;idx=Math.max(0,Math.min(slides.length-1,n));slides.forEach(function(s,i){s.classList.toggle("is-active",i===idx);});if(counter)counter.textContent=(idx+1)+" / "+slides.length;}',
		'slides.forEach(function(s,i){s.addEventListener("click",function(){if(document.body.classList.contains("grid-mode")){document.body.classList.remove("grid-mode");show(i);}});});',
		'document.getElementById("cde-prev").addEventListener("click",function(){show(idx-1);});',
		'document.getElementById("cde-next").addEventListener("click",function(){show(idx+1);});',
		'document.getElementById("cde-grid").addEventListener("click",function(){document.body.classList.toggle("grid-mode");});',
		'document.getElementById("cde-print").addEventListener("click",function(){window.print();});',
		'document.addEventListener("keydown",function(e){if(e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==="ArrowRight"||e.key==="PageDown"||e.key===" "){e.preventDefault();show(idx+1);}else if(e.key==="ArrowLeft"||e.key==="PageUp"){e.preventDefault();show(idx-1);}else if(e.key==="Home"){show(0);}else if(e.key==="End"){show(slides.length-1);}else if(e.key==="g"||e.key==="G"){document.body.classList.toggle("grid-mode");}else if(e.key==="p"||e.key==="P"){window.print();}});',
		'show(0);',
		'})();',
		'</script>',
		'</body>',
		'</html>',
	].join('\n');
}
