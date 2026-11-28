import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { lastNotice, pluginId, reloadPlugin } from './load';

const SAMPLE_CANVAS = JSON.stringify(
	{
		nodes: [
			{ id: 'g1', type: 'group', x: 0, y: 0, width: 420, height: 280, label: 'Intro Frame' },
			{ id: 'g2', type: 'group', x: 520, y: 0, width: 420, height: 280, label: 'Details Frame' },
			{ id: 'n1', type: 'text', x: 20, y: 40, width: 220, height: 120, text: 'Welcome card' },
			{ id: 'n2', type: 'file', x: 540, y: 40, width: 220, height: 120, file: 'Notes/Linked.md' },
		],
		edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'expands' }],
	},
	null,
	2,
);

describe(`${pluginId} end-to-end tests`, function () {
	it('loads and reloads without captured errors', async function () {
		const state = await reloadPlugin(pluginId);
		expect(state).toEqual({ enabled: true, reloaded: true, errors: [] });
	});

	it('opens the settings tab and renders controls without error', async function () {
		const result = await browser.executeObsidian(async ({ app }, id) => {
			interface SettingApi {
				open(): void;
				close(): void;
				openTabById(tabId: string): void;
				activeTab?: { containerEl?: HTMLElement };
			}
			const errors: string[] = [];
			const origError = console.error;
			const onErr = (e: ErrorEvent) => errors.push(String(e.message));
			console.error = (...args: unknown[]) => {
				errors.push(args.map(String).join(' '));
				origError(...args);
			};
			window.addEventListener('error', onErr);
			try {
				const setting = (app as unknown as { setting: SettingApi }).setting;
				setting.open();
				setting.openTabById(id);
				await new Promise((r) => setTimeout(r, 400));
				const container = setting.activeTab?.containerEl ?? document.querySelector('.vertical-tab-content');
				const items = container ? container.querySelectorAll('.setting-item').length : 0;
				const text = container?.textContent ?? '';
				setting.close();
				return { items, hasOutputFolder: text.includes('Output folder'), hasPro: text.includes('Pro'), errors };
			} finally {
				console.error = origError;
				window.removeEventListener('error', onErr);
			}
		}, pluginId);

		expect(result.errors).toEqual([]);
		expect(result.items).toBeGreaterThanOrEqual(5);
		expect(result.hasOutputFolder).toBe(true);
		expect(result.hasPro).toBe(true);
	});

	it('exports SVG diagram, PNG image, and non-destructive Markdown outline for free', async function () {
		await obsidianPage.write('Notes/Linked.md', '## Embedded Note\nKey point inside slide.');
		await obsidianPage.write('Deck.canvas', SAMPLE_CANVAS);

		const outputs = await browser.executeObsidian(async ({ app }, id) => {
			interface DeckPlugin {
				exportCanvasFile(file: unknown, format: string): Promise<string | null>;
			}
			const p = (app as unknown as { plugins: { plugins: Record<string, DeckPlugin> } }).plugins.plugins[id]!;
			const file = app.vault.getAbstractFileByPath('Deck.canvas')!;
			const svgPath = await p.exportCanvasFile(file, 'svg');
			const pngPath = await p.exportCanvasFile(file, 'png');
			const mdPath = await p.exportCanvasFile(file, 'markdown');
			// Simulate user editing the exported outline, then exporting again.
			if (mdPath) {
				await app.vault.adapter.write(mdPath, '# User Edited Outline\nKeep my edits.');
			}
			const mdPath2 = await p.exportCanvasFile(file, 'markdown');
			const svgContent = svgPath ? await app.vault.adapter.read(svgPath) : '';
			const pngBuf = pngPath ? new Uint8Array(await app.vault.adapter.readBinary(pngPath)) : new Uint8Array();
			const pngHeader = Array.from(pngBuf.slice(0, 4));
			const mdOriginal = mdPath ? await app.vault.adapter.read(mdPath) : '';
			const mdSecond = mdPath2 ? await app.vault.adapter.read(mdPath2) : '';
			return {
				svgPath,
				pngPath,
				pngSize: pngBuf.byteLength,
				pngHeader,
				mdPath,
				mdPath2,
				svgContent,
				mdOriginal,
				mdSecond,
			};
		}, pluginId);

		expect(outputs.svgPath).toBe('Deck-diagram.svg');
		expect(outputs.svgContent).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
		expect(outputs.svgContent).toContain('Intro Frame');
		expect(outputs.pngPath).toBe('Deck-diagram.png');
		expect(outputs.pngHeader).toEqual([0x89, 0x50, 0x4e, 0x47]);
		expect(outputs.pngSize).toBeGreaterThan(200);
		expect(outputs.mdPath).toBe('Deck-outline.md');
		expect(outputs.mdPath2).toBe('Deck-outline 1.md');
		expect(outputs.mdOriginal).toContain('Keep my edits.');
		expect(outputs.mdSecond).toContain('## Intro Frame');
		expect(outputs.mdSecond).toContain('[[Notes/Linked.md]]');
	});

	it('guards Pro slide deck when signed out and exports deck and tiles with Pro', async function () {
		await browser.executeObsidian(async ({ app }, id) => {
			interface DeckPlugin {
				pro: { signOut(): void };
				exportCanvasFile(file: unknown, format: string): Promise<string | null>;
			}
			const p = (app as unknown as { plugins: { plugins: Record<string, DeckPlugin> } }).plugins.plugins[id]!;
			p.pro.signOut();
			const file = app.vault.getAbstractFileByPath('Deck.canvas')!;
			await p.exportCanvasFile(file, 'deck');
		}, pluginId);

		await browser.waitUntil(async () => (await lastNotice()).includes('Pro is needed'), { timeout: 5000 });

		const proOutputs = await browser.executeObsidian(async ({ app }, id) => {
			interface TestPro {
				opts: { http: () => Promise<unknown> };
				refreshNow(): Promise<void>;
			}
			interface DeckPlugin {
				pro: TestPro;
				exportCanvasFile(file: unknown, format: string): Promise<string | null>;
			}
			const p = (app as unknown as { plugins: { plugins: Record<string, DeckPlugin> } }).plugins.plugins[id]!;
			p.pro.opts.http = async () => ({
				status: 200,
				json: {
					data: {
						viewer: { login: 'test-reader' },
						user: {
							sponsorshipForViewerAsSponsor: {
								isActive: true,
								isOneTimePayment: false,
								tier: { name: '$5 a month', monthlyPriceInCents: 500 },
							},
						},
					},
				},
			});
			app.secretStorage.setSecret('canvas-deck-export-github-token', 'gho_' + '0'.repeat(36));
			await p.pro.refreshNow();

			const file = app.vault.getAbstractFileByPath('Deck.canvas')!;
			const deckPath = await p.exportCanvasFile(file, 'deck');
			const tilesPath = await p.exportCanvasFile(file, 'tiles');
			const deckHtml = deckPath ? await app.vault.adapter.read(deckPath) : '';
			const tilesHtml = tilesPath ? await app.vault.adapter.read(tilesPath) : '';
			return { deckPath, tilesPath, deckHtml, tilesHtml };
		}, pluginId);

		expect(proOutputs.deckPath).toBe('Deck-deck.html');
		expect(proOutputs.deckHtml).toContain('Intro Frame');
		expect(proOutputs.deckHtml).toContain('Key point inside slide.');
		expect(proOutputs.tilesPath).toBe('Deck-tiles.html');
		expect(proOutputs.tilesHtml).toContain('Tile R1C1');
	});
});
