import type { CanvasData, CanvasEdge, CanvasGroupNode, CanvasNode } from './canvas-types';
import { fileNodeKey, nodeTitle } from './canvas-types';

export type OutlineOrderMode = 'position' | 'flow';

export interface SlideFrame {
	id: string;
	title: string;
	group: CanvasGroupNode | null;
	nodes: CanvasNode[];
	edges: CanvasEdge[];
}

export interface OutlineOptions {
	title: string;
	orderMode: OutlineOrderMode;
	includeUnframed?: boolean;
	resolvedFiles?: Readonly<Record<string, string>>;
}

/** Deterministic spatial comparator with transitive row quantization (24px rows), then x, y, and id. */
export function compareByPosition(a: CanvasNode, b: CanvasNode): number {
	const rowDiff = Math.floor(a.y / 24) - Math.floor(b.y / 24);
	if (rowDiff !== 0) return rowDiff;
	if (a.x !== b.x) return a.x - b.x;
	if (a.y !== b.y) return a.y - b.y;
	return a.id.localeCompare(b.id);
}

function topoOrderIds<T extends CanvasNode>(items: readonly T[], directedPairs: ReadonlyArray<readonly [string, string]>): T[] {
	const byId = new Map<string, T>();
	const inDegree = new Map<string, number>();
	const adj = new Map<string, string[]>();
	for (const item of items) {
		byId.set(item.id, item);
		inDegree.set(item.id, 0);
		adj.set(item.id, []);
	}
	const seenEdge = new Set<string>();
	for (const [from, to] of directedPairs) {
		if (from === to) continue;
		if (!byId.has(from) || !byId.has(to)) continue;
		const key = `${from}\0${to}`;
		if (seenEdge.has(key)) continue;
		seenEdge.add(key);
		adj.get(from)?.push(to);
		inDegree.set(to, (inDegree.get(to) ?? 0) + 1);
	}

	const remaining = new Set<string>(byId.keys());
	const result: T[] = [];

	while (remaining.size > 0) {
		const ready: T[] = [];
		for (const id of remaining) {
			if ((inDegree.get(id) ?? 0) === 0) {
				const node = byId.get(id);
				if (node) ready.push(node);
			}
		}

		let next: T | undefined;
		if (ready.length > 0) {
			ready.sort(compareByPosition);
			next = ready[0];
		} else {
			// Cycle break: pick the remaining node with lowest in-degree, then position order.
			const candidates = [...remaining]
				.map((id) => byId.get(id))
				.filter((n): n is T => n !== undefined);
			candidates.sort((a, b) => {
				const degDiff = (inDegree.get(a.id) ?? 0) - (inDegree.get(b.id) ?? 0);
				if (degDiff !== 0) return degDiff;
				return compareByPosition(a, b);
			});
			next = candidates[0];
		}

		if (!next) break;
		remaining.delete(next.id);
		result.push(next);
		for (const neighbor of adj.get(next.id) ?? []) {
			if (remaining.has(neighbor)) {
				inDegree.set(neighbor, Math.max(0, (inDegree.get(neighbor) ?? 1) - 1));
			}
		}
	}

	return result;
}

/** Orders non-group nodes either spatially or by directed edge flow (with deterministic cycle breaking). */
export function orderNodes(data: CanvasData, mode: OutlineOrderMode): CanvasNode[] {
	const contentNodes = data.nodes.filter((n) => n.type !== 'group');
	if (mode === 'position') {
		return [...contentNodes].sort(compareByPosition);
	}
	const pairs: Array<readonly [string, string]> = data.edges.map((e) => [e.fromNode, e.toNode]);
	return topoOrderIds(contentNodes, pairs);
}

function pointInsideGroup(cx: number, cy: number, group: CanvasGroupNode): boolean {
	return cx >= group.x && cx <= group.x + group.width && cy >= group.y && cy <= group.y + group.height;
}

/** Groups non-group nodes into ordered slide frames based on enclosing group nodes. */
export function extractSlideFrames(data: CanvasData, mode: OutlineOrderMode, includeUnframed = true): SlideFrame[] {
	const groups = data.nodes.filter((n): n is CanvasGroupNode => n.type === 'group');
	const contentNodes = data.nodes.filter((n) => n.type !== 'group');

	if (groups.length === 0) {
		const ordered = orderNodes(data, mode);
		if (ordered.length === 0) return [];
		return [
			{
				id: 'frame-default',
				title: 'Slide 1',
				group: null,
				nodes: ordered,
				edges: [...data.edges],
			},
		];
	}

	// Assign each content node to the smallest enclosing group by area.
	const membership = new Map<string, CanvasNode[]>();
	for (const g of groups) membership.set(g.id, []);
	const nodeToGroup = new Map<string, string>();
	const unframed: CanvasNode[] = [];

	for (const node of contentNodes) {
		const cx = node.x + node.width / 2;
		const cy = node.y + node.height / 2;
		let best: CanvasGroupNode | null = null;
		let bestArea = Number.POSITIVE_INFINITY;
		for (const g of groups) {
			if (!pointInsideGroup(cx, cy, g)) continue;
			const area = g.width * g.height;
			if (area < bestArea) {
				bestArea = area;
				best = g;
			}
		}
		if (best) {
			membership.get(best.id)?.push(node);
			nodeToGroup.set(node.id, best.id);
		} else {
			unframed.push(node);
		}
	}

	let orderedGroups: CanvasGroupNode[];
	if (mode === 'position') {
		orderedGroups = [...groups].sort(compareByPosition);
	} else {
		const groupPairs: Array<readonly [string, string]> = [];
		for (const e of data.edges) {
			const fromGroup = nodeToGroup.get(e.fromNode) ?? (membership.has(e.fromNode) ? e.fromNode : undefined);
			const toGroup = nodeToGroup.get(e.toNode) ?? (membership.has(e.toNode) ? e.toNode : undefined);
			if (fromGroup && toGroup && fromGroup !== toGroup) {
				groupPairs.push([fromGroup, toGroup]);
			}
		}
		orderedGroups = topoOrderIds(groups, groupPairs);
	}

	const frames: SlideFrame[] = orderedGroups.map((g, idx) => {
		const members = membership.get(g.id) ?? [];
		const memberIds = new Set(members.map((m) => m.id));
		const frameEdges = data.edges.filter((e) => memberIds.has(e.fromNode) && memberIds.has(e.toNode));
		const orderedMembers = orderNodes({ nodes: members, edges: frameEdges }, mode);
		return {
			id: g.id,
			title: g.label?.trim() || `Slide ${idx + 1}`,
			group: g,
			nodes: orderedMembers,
			edges: frameEdges,
		};
	});

	if (includeUnframed && unframed.length > 0) {
		const unframedIds = new Set(unframed.map((n) => n.id));
		const unframedEdges = data.edges.filter((e) => unframedIds.has(e.fromNode) && unframedIds.has(e.toNode));
		frames.push({
			id: 'frame-unframed',
			title: 'Unframed notes',
			group: null,
			nodes: orderNodes({ nodes: unframed, edges: unframedEdges }, mode),
			edges: unframedEdges,
		});
	}

	return frames;
}

function demoteHeadings(markdown: string, shift: number): string {
	let fenceChar = '';
	return markdown
		.split(/\r?\n/)
		.map((line) => {
			const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
			if (fenceMatch) {
				const ch = (fenceMatch[1] ?? '').charAt(0);
				if (!fenceChar) fenceChar = ch;
				else if (fenceChar === ch) fenceChar = '';
				return line;
			}
			if (fenceChar) return line;
			const match = /^(#{1,6})(\s+.*)$/.exec(line);
			if (!match) return line;
			const hashes = match[1] ?? '#';
			const rest = match[2] ?? '';
			const level = Math.min(6, hashes.length + shift);
			return `${'#'.repeat(level)}${rest}`;
		})
		.join('\n');
}

function formatLinkMarkdown(rawUrl: string): string {
	const trimmed = rawUrl.trim();
	if (trimmed.length === 0) return '- _Empty link_';
	const safeLabel = trimmed.replace(/[[\]]/g, '\\$&');
	const safeHref = trimmed.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
	return `- [${safeLabel}](${safeHref})`;
}

function formatNodeMarkdown(
	node: CanvasNode,
	outgoing: readonly CanvasEdge[],
	byId: ReadonlyMap<string, CanvasNode>,
	headingShift: number,
	resolvedFiles?: Readonly<Record<string, string>>,
): string {
	const lines: string[] = [];
	if (node.type === 'text') {
		const body = node.text.trim();
		lines.push(body.length > 0 ? demoteHeadings(body, headingShift) : '_Empty card_');
	} else if (node.type === 'file') {
		const linkTarget = fileNodeKey(node.file, node.subpath);
		lines.push(`- [[${linkTarget}]]`);
		const expanded = resolvedFiles?.[linkTarget];
		if (expanded && expanded.trim().length > 0) {
			lines.push('');
			lines.push(demoteHeadings(expanded.trim(), headingShift));
		}
	} else if (node.type === 'link') {
		lines.push(formatLinkMarkdown(node.url));
	}

	if (outgoing.length > 0) {
		const links: string[] = [];
		for (const edge of outgoing) {
			const target = byId.get(edge.toNode);
			if (!target) continue;
			const targetName = nodeTitle(target);
			links.push(edge.label ? `-> ${targetName} (${edge.label})` : `-> ${targetName}`);
		}
		if (links.length > 0) {
			lines.push('');
			for (const l of links) lines.push(`- ${l}`);
		}
	}

	return lines.join('\n');
}

/** Builds a clean linear Markdown outline from a canvas board. */
export function buildMarkdownOutline(data: CanvasData, options: OutlineOptions): string {
	const heading = options.title.trim() || 'Canvas Outline';
	const lines: string[] = [`# ${heading}`];

	if (data.nodes.length === 0) {
		lines.push('', '_This canvas has no nodes._', '');
		return lines.join('\n');
	}

	const byId = new Map<string, CanvasNode>(data.nodes.map((n) => [n.id, n]));
	const outgoingByNode = new Map<string, CanvasEdge[]>();
	for (const edge of data.edges) {
		const list = outgoingByNode.get(edge.fromNode) ?? [];
		list.push(edge);
		outgoingByNode.set(edge.fromNode, list);
	}

	const hasGroups = data.nodes.some((n) => n.type === 'group');
	if (hasGroups) {
		const frames = extractSlideFrames(data, options.orderMode, options.includeUnframed ?? true);
		for (const frame of frames) {
			lines.push('', `## ${frame.title}`);
			if (frame.nodes.length === 0) {
				lines.push('', '_Empty frame._');
				continue;
			}
			for (const node of frame.nodes) {
				const block = formatNodeMarkdown(node, outgoingByNode.get(node.id) ?? [], byId, 2, options.resolvedFiles);
				lines.push('', block);
			}
		}
	} else {
		const ordered = orderNodes(data, options.orderMode);
		for (const node of ordered) {
			const block = formatNodeMarkdown(node, outgoingByNode.get(node.id) ?? [], byId, 1, options.resolvedFiles);
			lines.push('', block);
		}
	}

	lines.push('');
	return lines.join('\n');
}
