export type CanvasNodeType = 'text' | 'file' | 'link' | 'group';
export type CanvasSide = 'top' | 'right' | 'bottom' | 'left';
export type CanvasEndStyle = 'none' | 'arrow';

export interface CanvasNodeBase {
	id: string;
	type: CanvasNodeType;
	x: number;
	y: number;
	width: number;
	height: number;
	color?: string;
}

export interface CanvasTextNode extends CanvasNodeBase {
	type: 'text';
	text: string;
}

export interface CanvasFileNode extends CanvasNodeBase {
	type: 'file';
	file: string;
	subpath?: string;
}

export interface CanvasLinkNode extends CanvasNodeBase {
	type: 'link';
	url: string;
}

export interface CanvasGroupNode extends CanvasNodeBase {
	type: 'group';
	label?: string;
	background?: string;
	backgroundStyle?: string;
}

export type CanvasNode = CanvasTextNode | CanvasFileNode | CanvasLinkNode | CanvasGroupNode;

export interface CanvasEdge {
	id: string;
	fromNode: string;
	fromSide?: CanvasSide;
	fromEnd?: CanvasEndStyle;
	toNode: string;
	toSide?: CanvasSide;
	toEnd?: CanvasEndStyle;
	color?: string;
	label?: string;
}

export interface CanvasData {
	nodes: CanvasNode[];
	edges: CanvasEdge[];
}

export interface CanvasBounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
	width: number;
	height: number;
}

export interface ParseCanvasResult {
	ok: boolean;
	data: CanvasData;
	error?: string;
}

const PRESET_COLORS: Record<string, string> = {
	'1': '#e05252',
	'2': '#e08e45',
	'3': '#d9b648',
	'4': '#4ea865',
	'5': '#4799b8',
	'6': '#9b6bcc',
};

const SAFE_COLOR_RE = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\(\s*[0-9.,%\s]+\s*\))$/i;
const VALID_SIDES: ReadonlySet<string> = new Set(['top', 'right', 'bottom', 'left']);
const VALID_ENDS: ReadonlySet<string> = new Set(['none', 'arrow']);

/** Resolves a JSON Canvas preset color (1..6) or validates a safe CSS color string. */
export function resolveCanvasColor(color: string | undefined, fallback: string): string {
	if (!color) return fallback;
	const trimmed = color.trim();
	if (trimmed in PRESET_COLORS) return PRESET_COLORS[trimmed] ?? fallback;
	if (SAFE_COLOR_RE.test(trimmed)) return trimmed;
	return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function optionalString(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function parseNode(raw: unknown): CanvasNode | null {
	if (!isRecord(raw)) return null;
	if (typeof raw.id !== 'string' || raw.id.length === 0) return null;
	const type = raw.type;
	if (type !== 'text' && type !== 'file' && type !== 'link' && type !== 'group') return null;

	const base: CanvasNodeBase = {
		id: raw.id,
		type,
		x: finiteNumber(raw.x, 0),
		y: finiteNumber(raw.y, 0),
		width: Math.max(1, finiteNumber(raw.width, 240)),
		height: Math.max(1, finiteNumber(raw.height, 120)),
		color: optionalString(raw.color),
	};

	if (type === 'text') {
		return { ...base, type: 'text', text: typeof raw.text === 'string' ? raw.text : '' };
	}
	if (type === 'file') {
		const file = typeof raw.file === 'string' ? raw.file : '';
		const subpath = optionalString(raw.subpath);
		return subpath ? { ...base, type: 'file', file, subpath } : { ...base, type: 'file', file };
	}
	if (type === 'link') {
		return { ...base, type: 'link', url: typeof raw.url === 'string' ? raw.url : '' };
	}
	const label = optionalString(raw.label);
	const background = optionalString(raw.background);
	const backgroundStyle = optionalString(raw.backgroundStyle);
	return {
		...base,
		type: 'group',
		...(label ? { label } : {}),
		...(background ? { background } : {}),
		...(backgroundStyle ? { backgroundStyle } : {}),
	};
}

function parseEdge(raw: unknown): CanvasEdge | null {
	if (!isRecord(raw)) return null;
	if (typeof raw.id !== 'string' || raw.id.length === 0) return null;
	if (typeof raw.fromNode !== 'string' || raw.fromNode.length === 0) return null;
	if (typeof raw.toNode !== 'string' || raw.toNode.length === 0) return null;

	const edge: CanvasEdge = {
		id: raw.id,
		fromNode: raw.fromNode,
		toNode: raw.toNode,
	};
	if (typeof raw.fromSide === 'string' && VALID_SIDES.has(raw.fromSide)) {
		edge.fromSide = raw.fromSide as CanvasSide;
	}
	if (typeof raw.toSide === 'string' && VALID_SIDES.has(raw.toSide)) {
		edge.toSide = raw.toSide as CanvasSide;
	}
	if (typeof raw.fromEnd === 'string' && VALID_ENDS.has(raw.fromEnd)) {
		edge.fromEnd = raw.fromEnd as CanvasEndStyle;
	}
	if (typeof raw.toEnd === 'string' && VALID_ENDS.has(raw.toEnd)) {
		edge.toEnd = raw.toEnd as CanvasEndStyle;
	}
	const color = optionalString(raw.color);
	if (color) edge.color = color;
	const label = optionalString(raw.label);
	if (label) edge.label = label;
	return edge;
}

/** Parses raw `.canvas` JSON text into validated nodes and edges without throwing. */
export function parseCanvasJson(raw: string): ParseCanvasResult {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return { ok: true, data: { nodes: [], edges: [] } };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(trimmed);
	} catch {
		return { ok: false, data: { nodes: [], edges: [] }, error: 'Canvas file is not valid JSON.' };
	}
	if (!isRecord(parsed)) {
		return { ok: false, data: { nodes: [], edges: [] }, error: 'Canvas file must be a JSON object.' };
	}
	const rawNodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
	const rawEdges = Array.isArray(parsed.edges) ? parsed.edges : [];
	const nodes: CanvasNode[] = [];
	const nodeIds = new Set<string>();
	for (const item of rawNodes) {
		const node = parseNode(item);
		if (node && !nodeIds.has(node.id)) {
			nodeIds.add(node.id);
			nodes.push(node);
		}
	}
	const edges: CanvasEdge[] = [];
	const edgeIds = new Set<string>();
	for (const item of rawEdges) {
		const edge = parseEdge(item);
		if (edge && !edgeIds.has(edge.id) && nodeIds.has(edge.fromNode) && nodeIds.has(edge.toNode)) {
			edgeIds.add(edge.id);
			edges.push(edge);
		}
	}
	return { ok: true, data: { nodes, edges } };
}

/** Computes a padded bounding box enclosing all nodes. */
export function computeBounds(nodes: readonly CanvasNode[], padding = 48): CanvasBounds {
	if (nodes.length === 0) {
		return { minX: 0, minY: 0, maxX: 640, maxY: 360, width: 640, height: 360 };
	}
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const n of nodes) {
		if (n.x < minX) minX = n.x;
		if (n.y < minY) minY = n.y;
		if (n.x + n.width > maxX) maxX = n.x + n.width;
		if (n.y + n.height > maxY) maxY = n.y + n.height;
	}
	const pad = Math.max(0, padding);
	const outMinX = minX - pad;
	const outMinY = minY - pad;
	const outMaxX = maxX + pad;
	const outMaxY = maxY + pad;
	return {
		minX: outMinX,
		minY: outMinY,
		maxX: outMaxX,
		maxY: outMaxY,
		width: Math.max(1, outMaxX - outMinX),
		height: Math.max(1, outMaxY - outMinY),
	};
}

/** Returns a unique lookup key for a canvas file node including any heading or block subpath. */
export function fileNodeKey(file: string, subpath?: string): string {
	return subpath ? `${file}${subpath}` : file;
}

/** Truncates a string by Unicode code points so surrogate pairs (emoji) are never split. */
export function truncateCodePoints(value: string, maxChars: number): string {
	const chars = [...value];
	if (chars.length <= maxChars) return value;
	return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

/** Returns a short human-readable title for any canvas node. */
export function nodeTitle(node: CanvasNode): string {
	if (node.type === 'group') return node.label?.trim() || 'Untitled frame';
	if (node.type === 'file') {
		const base = node.file.split('/').pop() ?? node.file;
		const clean = base.replace(/\.md$/i, '');
		return node.subpath ? `${clean}${node.subpath}` : clean || 'Untitled note';
	}
	if (node.type === 'link') return node.url.trim() || 'Link';
	const firstLine = node.text
		.split(/\r?\n/)
		.map((line) => line.replace(/^#+\s*/, '').trim())
		.find((line) => line.length > 0);
	if (!firstLine) return 'Untitled card';
	return truncateCodePoints(firstLine, 72);
}
