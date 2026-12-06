import { describe, expect, it } from 'vitest';
import vectors from './vectors/canvas-deck-export.json';
import { computeBounds, parseCanvasJson, resolveCanvasColor, type CanvasData } from '../src/canvas-types';
import { renderSafeMarkdownHtml, renderSlideDeckHtml } from '../src/deck-render';
import { buildMarkdownOutline, extractSlideFrames, orderNodes, type OutlineOptions } from '../src/order';
import { computePosterTilePlan, computePosterTiles, escapeXml, MAX_POSTER_TILES, renderCanvasSvg, renderTiledPrintHtml, wrapSvgText } from '../src/svg-render';

describe('golden vectors for canvas-deck-export', () => {
	for (const testCase of vectors.cases) {
		it(testCase.name, () => {
			const [data, options] = testCase.args as [CanvasData, OutlineOptions];
			expect(buildMarkdownOutline(data, options)).toBe(testCase.expected);
		});
	}
});

describe('parseCanvasJson and color validation', () => {
	it('handles empty input and rejects malformed JSON safely', () => {
		expect(parseCanvasJson('')).toEqual({ ok: true, data: { nodes: [], edges: [] } });
		const bad = parseCanvasJson('{not-json');
		expect(bad.ok).toBe(false);
		expect(bad.error).toContain('valid JSON');
		const arrayRoot = parseCanvasJson('[]');
		expect(arrayRoot.ok).toBe(false);
	});

	it('filters invalid nodes, duplicate ids, and dangling edges', () => {
		const raw = JSON.stringify({
			nodes: [
				{ id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 100, text: 'A', color: '1' },
				{ id: 'n1', type: 'text', x: 10, y: 10, width: 200, height: 100, text: 'Dup' },
				{ id: 'bad', type: 'unknown', x: 0, y: 0, width: 100, height: 100 },
				{ id: 'n2', type: 'file', x: 300, y: 0, width: 200, height: 100, file: 'Notes/A.md' },
			],
			edges: [
				{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'next' },
				{ id: 'e2', fromNode: 'n1', toNode: 'missing' },
			],
		});
		const parsed = parseCanvasJson(raw);
		expect(parsed.ok).toBe(true);
		expect(parsed.data.nodes).toHaveLength(2);
		expect(parsed.data.edges).toHaveLength(1);
	});

	it('sanitizes unsafe CSS colors', () => {
		expect(resolveCanvasColor('1', '#000')).toBe('#e05252');
		expect(resolveCanvasColor('#2563eb', '#000')).toBe('#2563eb');
		expect(resolveCanvasColor('red; background:url(javascript:alert(1))', '#000')).toBe('#000');
	});
});

describe('SVG rendering and Pro multi-page tiling', () => {
	const sample: CanvasData = {
		nodes: [
			{ id: 'g1', type: 'group', x: 0, y: 0, width: 520, height: 320, label: 'Frame <One>' },
			{ id: 't1', type: 'text', x: 20, y: 40, width: 200, height: 120, text: 'Hello <script>alert(1)</script>' },
			{ id: 'f1', type: 'file', x: 280, y: 40, width: 200, height: 120, file: 'Notes/Spec.md' },
			{ id: 'l1', type: 'link', x: 20, y: 180, width: 200, height: 100, url: 'https://notemods.com' },
		],
		edges: [
			{ id: 'e1', fromNode: 't1', toNode: 'f1', label: 'cites' },
		],
	};

	it('renders a standalone SVG with safe XML escaping, edges, file and link cards, and no external refs', () => {
		const svg = renderCanvasSvg(sample, { theme: 'light', title: 'Board <1>' });
		expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
		expect(svg).toContain('<title>Board &lt;1&gt;</title>');
		expect(svg).toContain('Frame &lt;One&gt;');
		expect(svg).toContain('&lt;script&gt;');
		expect(svg).not.toContain('<script>');
		expect(svg).toContain('Spec');
		expect(svg).toContain('https://notemods.com');
		expect(svg).toContain('cites');
		expect(svg).toContain('marker-end="url(#cde-arrow)"');
		expect(svg).not.toContain('xlink:href');
		expect(escapeXml(`"a"&'b'`)).toBe('&quot;a&quot;&amp;&#39;b&#39;');
	});

	it('splits large bounds into ordered vector print tiles sized to printable area', () => {
		const bounds = computeBounds(sample.nodes, 48);
		const tiles = computePosterTiles(bounds, { paperSize: 'a4', orientation: 'landscape', columns: 2 });
		expect(tiles.length).toBeGreaterThanOrEqual(2);
		expect(tiles[0]?.row).toBe(1);
		expect(tiles[0]?.col).toBe(1);
		expect(tiles[1]?.col).toBe(2);

		const html = renderTiledPrintHtml(sample, {
			title: 'Poster',
			theme: 'light',
			paperSize: 'letter',
			orientation: 'portrait',
			columns: 2,
			brandHeader: 'Acme Corp',
			brandFooter: 'Confidential',
		});
		expect(html).toContain('@page { size: letter portrait;');
		expect(html).toContain('max-height: 100vh');
		expect(html).toContain('cde-t1-arrow');
		expect(html).toContain('Acme Corp');
		expect(html).toContain('Confidential');
		expect(html).toContain('Tile R1C1');
		expect(html).toContain('Print / PDF');
	});

	it('matches custom edge arrowhead color and widens columns instead of dropping tall board rows', () => {
		const colored: CanvasData = {
			nodes: [
				{ id: 'a', type: 'text', x: 0, y: 0, width: 200, height: 100, text: 'A' },
				{ id: 'b', type: 'text', x: 300, y: 0, width: 200, height: 100, text: 'B' },
			],
			edges: [{ id: 'e1', fromNode: 'a', toNode: 'b', color: '#e05252' }],
		};
		const svg = renderCanvasSvg(colored, { theme: 'light' });
		expect(svg).toContain('fill="#e05252"');
		expect(svg).toContain('marker-end="url(#cde-arrow-c1)"');

		const tallBounds = { minX: 0, minY: 0, maxX: 500, maxY: 40000, width: 500, height: 40000 };
		const plan = computePosterTilePlan(tallBounds, { paperSize: 'a4', orientation: 'landscape', columns: 2 });
		expect(plan.tiles.length).toBeLessThanOrEqual(MAX_POSTER_TILES);
		expect(plan.truncated).toBe(true);
	});

	it('strips XML 1.0 control chars, preserves emoji code points, and draws outer groups before nested groups', () => {
		expect(escapeXml('ok\u0000\u0007\u001f!')).toBe('ok!');
		const wrapped = wrapSvgText('😀😁😂😃😄😅😆😇😈😉😊😋', 9, 2);
		expect(wrapped[0]?.endsWith('…')).toBe(true);
		expect(wrapped[0]).not.toMatch(/[\uD800-\uDBFF]$/);

		const nested: CanvasData = {
			nodes: [
				{ id: 'inner', type: 'group', x: 40, y: 40, width: 200, height: 150, label: 'Inner' },
				{ id: 'outer', type: 'group', x: 0, y: 0, width: 600, height: 400, label: 'Outer' },
			],
			edges: [],
		};
		const svg = renderCanvasSvg(nested, { theme: 'light' });
		expect(svg.indexOf('data-node-id="outer"')).toBeLessThan(svg.indexOf('data-node-id="inner"'));
	});
});

describe('Markdown link escaping and heading demotion', () => {
	it('escapes parentheses in link URLs, handles empty links, demotes text headings, and preserves fenced code comments', () => {
		const data: CanvasData = {
			nodes: [
				{ id: 'g1', type: 'group', x: 0, y: 0, width: 400, height: 400, label: 'Section' },
				{ id: 't1', type: 'text', x: 20, y: 40, width: 200, height: 100, text: '# Card Title\n```bash\n# keep comment\necho hi\n```' },
				{ id: 'l1', type: 'link', x: 20, y: 160, width: 200, height: 80, url: 'https://notemods.com/a_(b)' },
				{ id: 'l2', type: 'link', x: 20, y: 260, width: 200, height: 80, url: '' },
			],
			edges: [],
		};
		const md = buildMarkdownOutline(data, { title: 'Board', orderMode: 'position' });
		expect(md).toContain('### Card Title');
		expect(md).toContain('\n# keep comment\n');
		expect(md).not.toContain('### keep comment');
		expect(md).toContain('[https://notemods.com/a_(b)](https://notemods.com/a_%28b%29)');
		expect(md).toContain('_Empty link_');
	});
});

describe('Pro slide deck rendering', () => {
	const deckData: CanvasData = {
		nodes: [
			{ id: 'g1', type: 'group', x: 0, y: 0, width: 420, height: 300, label: 'Problem' },
			{ id: 'g2', type: 'group', x: 520, y: 0, width: 420, height: 300, label: 'Solution' },
			{ id: 'n1', type: 'text', x: 20, y: 40, width: 240, height: 120, text: '# Context\n- Bullet one' },
			{ id: 'n2', type: 'file', x: 540, y: 40, width: 240, height: 120, file: 'Docs/Architecture.md' },
		],
		edges: [
			{ id: 'e1', fromNode: 'n2', toNode: 'n1' },
		],
	};

	it('orders frames by position or by inter-group edge flow', () => {
		expect(extractSlideFrames(deckData, 'position').map((f) => f.title)).toEqual(['Problem', 'Solution']);
		expect(extractSlideFrames(deckData, 'flow').map((f) => f.title)).toEqual(['Solution', 'Problem']);
		expect(orderNodes(deckData, 'flow').map((n) => n.id)).toEqual(['n2', 'n1']);
	});

	it('renders self-contained HTML deck with unique SVG markers, dark print overrides, stripped frontmatter, and safe inline code', () => {
		const html = renderSlideDeckHtml(deckData, {
			title: 'Architecture Review',
			orderMode: 'position',
			theme: 'dark',
			slideLayout: 'hybrid',
			includeUnframed: true,
			expandEmbeddedNotes: true,
			brandHeader: 'Engineering Team',
			brandFooter: 'Q4 Roadmap',
			resolvedFiles: {
				'Docs/Architecture.md': '---\ntags: [arch]\n---\n## Overview\n**Local** execution with `a * b * c` code.',
			},
		});
		expect(html).toContain('<!DOCTYPE html>');
		expect(html).toContain('ArrowRight');
		expect(html).toContain('@media print');
		expect(html).toContain('.slide-card { background: #f8fafc !important;');
		expect(html).toContain('id="cde-s0-arrow"');
		expect(html).toContain('id="cde-s1-arrow"');
		expect(html).toContain('Engineering Team');
		expect(html).toContain('Q4 Roadmap');
		expect(html).toContain('<strong>Local</strong>');
		expect(html).toContain('<code>a * b * c</code>');
		expect(html).not.toContain('tags: [arch]');
		expect(renderSafeMarkdownHtml('<img src=x onerror=alert(1)>')).not.toContain('<img');
	});

	it('renders ordered lists, tilde fences, BOM frontmatter, and safe HTTP links in slide Markdown', () => {
		const md = [
			'\uFEFF---  ',
			'title: Hidden',
			'---   ',
			'1. First step with [Docs](https://example.com/guide)',
			'2. Ignore [Bad](javascript:alert(1)) link',
			'~~~ts',
			'const x = 1;',
			'~~~',
		].join('\n');
		const rendered = renderSafeMarkdownHtml(md);
		expect(rendered).not.toContain('Hidden');
		expect(rendered).toContain('<ol>');
		expect(rendered).toContain('<a href="https://example.com/guide" rel="noopener noreferrer">Docs</a>');
		expect(rendered).not.toContain('href="javascript:');
		expect(rendered).toContain('<pre><code>const x = 1;</code></pre>');
	});
});
