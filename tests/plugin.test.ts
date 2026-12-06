import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, Modal, Notice } from 'obsidian-test-mocks/obsidian';
import type { TFile } from 'obsidian';
import CanvasDeckExportPlugin from '../src/main';
import { CanvasExportModal } from '../src/modal';
import { CanvasDeckExportSettingTab, DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import { monthlySponsorUrl, PRO_MONTHLY_CHECKOUT_URL_V2, PRO_SPONSOR_CHECKOUT_URL_V2, sponsorUrl, TIER2_CUTOFF_MS } from '../src/license/github';
import { PRO_VALUE_HEADLINE } from '../src/license/pro-value-card';
import { SPONSORS } from '../src/pro';
import manifest from '../manifest.json';
import whatsNew from '../src/whats-new.json';

const plugins: CanvasDeckExportPlugin[] = [];

afterEach(() => {
	for (const p of plugins.splice(0)) p.onunload();
	vi.restoreAllMocks();
});

const SAMPLE_CANVAS = JSON.stringify({
	nodes: [
		{ id: 'g1', type: 'group', x: 0, y: 0, width: 420, height: 260, label: 'Kickoff' },
		{ id: 'n1', type: 'text', x: 20, y: 40, width: 180, height: 100, text: 'Goals' },
		{ id: 'n2', type: 'file', x: 220, y: 40, width: 180, height: 100, file: 'Notes/Details.md' },
	],
	edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'details' }],
});

async function setup(files: Record<string, string> = {
	'Boards/Roadmap.canvas': SAMPLE_CANVAS,
	'Notes/Details.md': 'Expanded **note** body.',
}) {
	const app = App.createConfigured__({ files });
	const plugin = new CanvasDeckExportPlugin(app as never, manifest as never);
	plugins.push(plugin);
	vi.spyOn(plugin, 'loadData').mockResolvedValue(null);
	vi.spyOn(plugin, 'saveData').mockResolvedValue(undefined);
	const notices: string[] = [];
	vi.spyOn(Notice.prototype, 'constructor__').mockImplementation((m: DocumentFragment | string) => {
		notices.push(String(typeof m === 'string' ? m : m.textContent));
	});
	await plugin.onload();
	const canvasFile = app.vault.getAbstractFileByPath('Boards/Roadmap.canvas') as unknown as TFile;
	const read = async (p: string): Promise<string | null> =>
		(await app.vault.adapter.exists(p)) ? app.vault.adapter.read(p) : null;
	return { app, plugin, canvasFile, notices, read };
}

describe('normalizeSettings and manifest sync', () => {
	it('repairs missing and out-of-range values', () => {
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
		const repaired = normalizeSettings({
			outputFolder: '/Exports/',
			orderMode: 'flow',
			theme: 'dark',
			pngScale: 99,
			tileColumns: 42,
			slideLayout: 'cards',
		});
		expect(repaired.outputFolder).toBe('/Exports/');
		expect(repaired.orderMode).toBe('flow');
		expect(repaired.theme).toBe('dark');
		expect(repaired.pngScale).toBe(2);
		expect(repaired.tileColumns).toBe(6);
		expect(repaired.slideLayout).toBe('cards');
	});

	it('keeps whats-new.json in sync with manifest.json', () => {
		expect(whatsNew.id).toBe(manifest.id);
		expect(whatsNew.version).toBe(manifest.version);
	});
});

describe('CanvasDeckExportPlugin lifecycle and exports', () => {
	it('exports SVG and Markdown outline for free', async () => {
		const { plugin, canvasFile, read } = await setup();
		const svgPath = await plugin.exportCanvasFile(canvasFile, 'svg');
		expect(svgPath).toBe('Boards/Roadmap-diagram.svg');
		expect(await read('Boards/Roadmap-diagram.svg')).toContain('<svg xmlns="http://www.w3.org/2000/svg"');

		const mdPath = await plugin.exportCanvasFile(canvasFile, 'markdown');
		expect(mdPath).toBe('Boards/Roadmap-outline.md');
		const md = await read('Boards/Roadmap-outline.md');
		expect(md).toContain('## Kickoff');
		expect(md).toContain('[[Notes/Details.md]]');

		// Second export never overwrites the user's existing or edited outline note.
		const secondMdPath = await plugin.exportCanvasFile(canvasFile, 'markdown');
		expect(secondMdPath).toBe('Boards/Roadmap-outline 1.md');
		expect(await read('Boards/Roadmap-outline.md')).toBe(md);
		expect(await read('Boards/Roadmap-outline 1.md')).toContain('## Kickoff');
	});

	it('blocks Pro slide deck and tiled print when signed out and unlocks with Pro', async () => {
		const { plugin, canvasFile, notices, read } = await setup();
		expect(await plugin.exportCanvasFile(canvasFile, 'deck')).toBeNull();
		expect(await plugin.exportCanvasFile(canvasFile, 'tiles')).toBeNull();
		expect(notices.join(' ')).toContain('Pro is needed');

		vi.spyOn(plugin.pro!, 'isPro').mockReturnValue(true);
		const deckPath = await plugin.exportCanvasFile(canvasFile, 'deck');
		expect(deckPath).toBe('Boards/Roadmap-deck.html');
		expect(await read('Boards/Roadmap-deck.html')).toContain('Expanded <strong>note</strong> body.');

		const tilesPath = await plugin.exportCanvasFile(canvasFile, 'tiles');
		expect(tilesPath).toBe('Boards/Roadmap-tiles.html');
		expect(await read('Boards/Roadmap-tiles.html')).toContain('Tile R1C1');
	});

	it('expands distinct heading subpaths of the same note into separate Pro slides', async () => {
		const subpathCanvas = JSON.stringify({
			nodes: [
				{ id: 'g1', type: 'group', x: 0, y: 0, width: 400, height: 260, label: 'Slide A' },
				{ id: 'g2', type: 'group', x: 500, y: 0, width: 400, height: 260, label: 'Slide B' },
				{ id: 'f1', type: 'file', x: 20, y: 40, width: 220, height: 120, file: 'Notes/Spec.md', subpath: '#Goals' },
				{ id: 'f2', type: 'file', x: 520, y: 40, width: 220, height: 120, file: 'Notes/Spec.md', subpath: '#Timeline' },
			],
			edges: [],
		});
		const { app, plugin, read } = await setup({
			'Boards/Subpath.canvas': subpathCanvas,
			'Notes/Spec.md': '# Goals\nGoal alpha.\n\n# Timeline\nMilestone beta.\n',
		});
		vi.spyOn(plugin.pro!, 'isPro').mockReturnValue(true);
		const file = app.vault.getAbstractFileByPath('Boards/Subpath.canvas') as unknown as TFile;
		const deckPath = await plugin.exportCanvasFile(file, 'deck');
		expect(deckPath).toBe('Boards/Subpath-deck.html');
		const html = (await read('Boards/Subpath-deck.html')) ?? '';
		expect(html).toContain('Goal alpha.');
		expect(html).toContain('Milestone beta.');
	});

	it('opens the export modal, reveals the Pro card when a Pro format is selected, and invokes upgrade', async () => {
		const { app, plugin, canvasFile } = await setup();
		let captured: Modal | null = null;
		vi.spyOn(Modal.prototype, 'constructor__').mockImplementation(function (this: Modal) {
			captured = this;
		});
		const upgradeSpy = vi.spyOn(plugin, 'openProUpgrade').mockImplementation(() => undefined);
		const modal = new CanvasExportModal(app as never, plugin, [canvasFile], canvasFile);
		modal.open();
		expect(captured).not.toBeNull();
		const proCard = modal.contentEl.querySelector('.cde-pro-card');
		expect(proCard?.classList.contains('cde-hidden')).toBe(true);

		const selects = modal.contentEl.querySelectorAll('select');
		const formatSelect = selects[1] as HTMLSelectElement | undefined;
		expect(formatSelect).toBeDefined();
		if (formatSelect) {
			formatSelect.value = 'deck';
			formatSelect.dispatchEvent(new Event('change'));
		}
		expect(proCard?.classList.contains('cde-hidden')).toBe(false);
		const buyBtn = proCard?.querySelector('button.mod-cta') as HTMLButtonElement | null;
		buyBtn?.click();
		expect(upgradeSpy).toHaveBeenCalledTimes(1);
		modal.close();
	});

	it('shows a clear notice and writes nothing when exporting malformed canvas JSON', async () => {
		const { app, plugin, notices, read } = await setup({
			'Boards/Broken.canvas': '{ invalid json',
		});
		const broken = app.vault.getAbstractFileByPath('Boards/Broken.canvas') as unknown as TFile;
		const res = await plugin.exportCanvasFile(broken, 'svg');
		expect(res).toBeNull();
		expect(notices.join(' ')).toContain('valid JSON');
		expect(await read('Boards/Broken-diagram.svg')).toBeNull();
	});

	it('returns declarative setting definitions including Pro and hello items', async () => {
		const { app, plugin } = await setup();
		const tab = new CanvasDeckExportSettingTab(app as never, plugin);
		tab.plugin = plugin;
		const defs = tab.getSettingDefinitions();
		expect(defs.length).toBeGreaterThan(5);
	});

	it('wires ARIA labels, live status, keyboard export shortcut, and dual Pro checkout buttons in modal', async () => {
		const { app, plugin, canvasFile } = await setup();
		const monthlySpy = vi.spyOn(plugin, 'openProMonthlyUpgrade').mockImplementation(() => undefined);
		const exportSpy = vi.spyOn(plugin, 'exportCanvasFile').mockResolvedValue('Boards/Roadmap-diagram.svg');
		const modal = new CanvasExportModal(app as never, plugin, [canvasFile], canvasFile);
		modal.open();

		const selects = modal.contentEl.querySelectorAll('select');
		expect(selects[0]?.getAttribute('aria-label')).toBe('Canvas file to export');
		expect(selects[1]?.getAttribute('aria-label')).toBe('Export format');

		const status = modal.contentEl.querySelector('[role="status"]');
		expect(status?.getAttribute('aria-live')).toBe('polite');
		expect(status?.textContent).toContain('Ready to export');

		const formatSelect = selects[1] as HTMLSelectElement;
		formatSelect.value = 'deck';
		formatSelect.dispatchEvent(new Event('change'));
		expect(status?.textContent).toContain('Pro is required');

		const monthlyBtn = modal.contentEl.querySelector('.cde-pro-monthly-btn') as HTMLButtonElement | null;
		expect(monthlyBtn?.textContent).toContain('$9/mo');
		monthlyBtn?.click();
		expect(monthlySpy).toHaveBeenCalledTimes(1);

		modal.contentEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
		expect(exportSpy).toHaveBeenCalledWith(canvasFile, 'deck');
	});

	it('handles null file guard and exposes both $29 lifetime and $9/mo checkout URLs with 278+ copy', async () => {
		const { plugin } = await setup();
		expect(await plugin.exportCanvasFile(null, 'svg')).toBeNull();
		expect(TIER2_CUTOFF_MS).toBeGreaterThan(0);
		expect(PRO_SPONSOR_CHECKOUT_URL_V2).toContain('tier_id=690565&frequency=one-time');
		expect(PRO_MONTHLY_CHECKOUT_URL_V2).toContain('tier_id=690564&frequency=recurring');
		expect(sponsorUrl({ ...SPONSORS, source: 'canvas-deck-export' })).toContain('tier_id=690565&frequency=one-time');
		expect(monthlySponsorUrl({ ...SPONSORS, source: 'canvas-deck-export' })).toContain('tier_id=690564&frequency=recurring');
		expect(PRO_VALUE_HEADLINE).toContain('278+');
	});
});
