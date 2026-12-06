import { Notice, Plugin, TFile, normalizePath } from 'obsidian';
import { createGitHubSponsors, showProNotice } from './license/github-obsidian';
import { monthlySponsorUrl, sponsorUrl, type SponsorsManager } from './license/index';
import { setupHello } from './hello/index';
import { computeBounds, fileNodeKey, parseCanvasJson, type CanvasData } from './canvas-types';
import { renderSlideDeckHtml } from './deck-render';
import { CanvasExportModal } from './modal';
import { buildMarkdownOutline } from './order';
import { SPONSORS } from './pro';
import {
	CanvasDeckExportSettingTab,
	DEFAULT_SETTINGS,
	normalizeSettings,
	type CanvasDeckExportSettings,
} from './settings';
import { computePosterTilePlan, MAX_POSTER_TILES, renderCanvasSvg, renderTiledPrintHtml, svgToPngBytes } from './svg-render';
import WHATS_NEW from './whats-new.json';

export type ExportFormat = 'svg' | 'png' | 'markdown' | 'deck' | 'tiles';

const MAX_EXPANDED_NOTES = 100;
const MAX_NOTE_BYTES = 100_000;

export default class CanvasDeckExportPlugin extends Plugin {
	settings: CanvasDeckExportSettings = { ...DEFAULT_SETTINGS };
	pro: SponsorsManager | null = null;
	private settingTab: CanvasDeckExportSettingTab | null = null;
	private activeModal: CanvasExportModal | null = null;
	private activeExports = new Map<string, Promise<string | null>>();
	private disposed = false;

	async onload(): Promise<void> {
		setupHello(this, WHATS_NEW);
		this.disposed = false;

		const loaded = (await this.loadData()) as Partial<CanvasDeckExportSettings> | null;
		if (this.disposed) return;
		this.settings = normalizeSettings(loaded);

		const pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		pro.init();
		this.pro = pro;

		const tab = new CanvasDeckExportSettingTab(this.app, this);
		this.settingTab = tab;
		this.addSettingTab(tab);
		this.register(pro.onChange(() => tab.update()));

		this.addRibbonIcon('presentation', 'Export canvas', () => {
			this.openExportModal();
		});

		this.addCommand({
			id: 'open-export-modal',
			name: 'Export canvas',
			callback: () => this.openExportModal(),
		});

		this.addCommand({
			id: 'export-svg',
			name: 'Export active canvas as SVG',
			checkCallback: (checking) => {
				if (!this.getActiveCanvasFile()) return false;
				if (!checking) void this.exportActiveCanvas('svg');
				return true;
			},
		});

		this.addCommand({
			id: 'export-png',
			name: 'Export active canvas as PNG',
			checkCallback: (checking) => {
				if (!this.getActiveCanvasFile()) return false;
				if (!checking) void this.exportActiveCanvas('png');
				return true;
			},
		});

		this.addCommand({
			id: 'export-markdown-outline',
			name: 'Export active canvas as Markdown outline',
			checkCallback: (checking) => {
				if (!this.getActiveCanvasFile()) return false;
				if (!checking) void this.exportActiveCanvas('markdown');
				return true;
			},
		});

		this.addCommand({
			id: 'export-slide-deck',
			name: 'Export active canvas as slide deck (Pro)',
			checkCallback: (checking) => {
				if (!this.getActiveCanvasFile()) return false;
				if (!checking) void this.exportActiveCanvas('deck');
				return true;
			},
		});

		this.addCommand({
			id: 'export-tiled-print',
			name: 'Export active canvas as tiled print pages (Pro)',
			checkCallback: (checking) => {
				if (!this.getActiveCanvasFile()) return false;
				if (!checking) void this.exportActiveCanvas('tiles');
				return true;
			},
		});

		this.addCommand({
			id: 'upgrade-to-pro',
			name: 'Upgrade to Pro',
			callback: () => this.openProUpgrade(),
		});

		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (!(file instanceof TFile) || file.extension !== 'canvas') return;
				menu.addItem((item) => {
					item
						.setTitle('Export canvas...')
						.setIcon('presentation')
						.onClick(() => this.openExportModal(file));
				});
			}),
		);

		this.app.workspace.onLayoutReady(() => {
			if (this.disposed) return;
			void pro.refresh();
			this.registerInterval(window.setInterval(() => void pro.refresh(), 6 * 60 * 60 * 1000));
		});
	}

	onunload(): void {
		this.disposed = true;
		this.activeModal?.close();
		this.activeModal = null;
		this.activeExports.clear();
	}

	async updateSetting(key: string, value: unknown): Promise<void> {
		const next = normalizeSettings({ ...this.settings, [key]: value });
		this.settings = next;
		await this.saveData(this.settings);
		if (key !== 'outputFolder' && key !== 'brandHeader' && key !== 'brandFooter') {
			this.settingTab?.update();
		}
	}

	openExportModal(initialFile?: TFile): void {
		if (this.disposed) return;
		const canvasFiles = this.app.vault
			.getFiles()
			.filter((f) => f.extension === 'canvas')
			.sort((a, b) => a.path.localeCompare(b.path));
		const active = initialFile ?? this.getActiveCanvasFile();
		this.activeModal?.close();
		const modal = new CanvasExportModal(this.app, this, canvasFiles, active, () => {
			if (this.activeModal === modal) this.activeModal = null;
		});
		this.activeModal = modal;
		modal.open();
	}

	openProUpgrade(): void {
		const url = sponsorUrl({ ...SPONSORS, source: this.manifest.id });
		window.open(url, '_blank', 'noopener');
	}

	openProMonthlyUpgrade(): void {
		const url = monthlySponsorUrl({ ...SPONSORS, source: this.manifest.id });
		window.open(url, '_blank', 'noopener');
	}

	openPluginSettings(): void {
		const settingApi = (this.app as unknown as {
			setting?: { open(): void; openTabById(id: string): void };
		}).setting;
		if (settingApi) {
			settingApi.open();
			settingApi.openTabById(this.manifest.id);
		}
	}

	getActiveCanvasFile(): TFile | null {
		const active = this.app.workspace.getActiveFile();
		if (active && active.extension === 'canvas') return active;
		return null;
	}

	async exportActiveCanvas(format: ExportFormat): Promise<string | null> {
		const file = this.getActiveCanvasFile();
		if (!file) {
			new Notice('Open a .canvas file first, or use "Export canvas" to pick one.');
			return null;
		}
		return this.exportCanvasFile(file, format);
	}

	async exportCanvasFile(file: TFile | null | undefined, format: ExportFormat): Promise<string | null> {
		if (this.disposed || !file || typeof file.path !== 'string') return null;
		const key = `${file.path}::${format}`;
		const prev = this.activeExports.get(key) ?? Promise.resolve(null);
		const run = prev.catch(() => null).then(() => this.runCanvasExport(file, format));
		this.activeExports.set(key, run);
		try {
			return await run;
		} finally {
			if (this.activeExports.get(key) === run) {
				this.activeExports.delete(key);
			}
		}
	}

	private async runCanvasExport(file: TFile, format: ExportFormat): Promise<string | null> {
		if (this.disposed) return null;

		const isProFormat = format === 'deck' || format === 'tiles';
		if (isProFormat && !this.pro?.isPro()) {
			showProNotice(
				this.pro,
				format === 'deck'
					? 'Pro is needed to export ordered slide decks.'
					: 'Pro is needed to export multi-page tiled print pages.',
			);
			return null;
		}

		let raw: string;
		try {
			raw = await this.app.vault.cachedRead(file);
		} catch {
			new Notice(`Could not read ${file.path}.`);
			return null;
		}
		if (this.disposed) return null;

		const parsed = parseCanvasJson(raw);
		if (!parsed.ok) {
			new Notice(parsed.error ?? 'Could not parse canvas file.');
			return null;
		}

		const data = parsed.data;
		const title = file.basename;

		try {
			if (format === 'markdown') {
				const md = buildMarkdownOutline(data, {
					title,
					orderMode: this.settings.orderMode,
					includeUnframed: this.settings.includeUnframed,
				});
				const outPath = await this.writeTextExport(file, 'outline', 'md', md);
				if (!outPath) return null;
				new Notice(`Exported Markdown outline to ${outPath}.`);
				return outPath;
			}

			if (format === 'svg') {
				const svg = renderCanvasSvg(data, {
					theme: this.settings.theme,
					title,
				});
				const outPath = await this.writeTextExport(file, 'diagram', 'svg', svg);
				if (!outPath) return null;
				new Notice(`Exported SVG diagram to ${outPath}.`);
				return outPath;
			}

			if (format === 'png') {
				const bounds = computeBounds(data.nodes, 48);
				const svg = renderCanvasSvg(data, {
					theme: this.settings.theme,
					title,
					viewBoxOverride: bounds,
				});
				const bytes = await svgToPngBytes(svg, bounds.width, bounds.height, this.settings.pngScale);
				if (this.disposed) return null;
				const outPath = await this.writeBinaryExport(file, 'diagram', 'png', bytes);
				if (!outPath) return null;
				new Notice(`Exported PNG image to ${outPath}.`);
				return outPath;
			}

			const resolvedFiles = this.settings.expandEmbeddedNotes
				? await this.resolveCanvasNotes(data)
				: {};
			if (this.disposed) return null;

			if (format === 'deck') {
				const html = renderSlideDeckHtml(data, {
					title,
					orderMode: this.settings.orderMode,
					theme: this.settings.theme,
					slideLayout: this.settings.slideLayout,
					includeUnframed: this.settings.includeUnframed,
					expandEmbeddedNotes: this.settings.expandEmbeddedNotes,
					brandHeader: this.settings.brandHeader,
					brandFooter: this.settings.brandFooter,
					resolvedFiles,
				});
				const outPath = await this.writeTextExport(file, 'deck', 'html', html);
				if (!outPath) return null;
				new Notice(`Exported Pro slide deck to ${outPath}.`);
				return outPath;
			}

			const fullBounds = computeBounds(data.nodes, 48);
			const plan = computePosterTilePlan(fullBounds, {
				paperSize: this.settings.tilePaperSize,
				orientation: this.settings.tileOrientation,
				columns: this.settings.tileColumns,
			});
			const html = renderTiledPrintHtml(data, {
				title,
				theme: this.settings.theme,
				paperSize: this.settings.tilePaperSize,
				orientation: this.settings.tileOrientation,
				columns: this.settings.tileColumns,
				brandHeader: this.settings.brandHeader,
				brandFooter: this.settings.brandFooter,
				resolvedFiles,
			});
			const outPath = await this.writeTextExport(file, 'tiles', 'html', html);
			if (!outPath) return null;
			if (plan.truncated) {
				new Notice(`Exported ${MAX_POSTER_TILES} tiled print pages to ${outPath} (page limit reached for this tall board).`);
			} else {
				new Notice(`Exported Pro tiled print pages to ${outPath}.`);
			}
			return outPath;
		} catch {
			new Notice(`Could not export ${file.path}. Check the output folder path and try again.`);
			return null;
		}
	}

	private async resolveCanvasNotes(data: CanvasData): Promise<Record<string, string>> {
		const out: Record<string, string> = {};
		const rawCache = new Map<string, string>();
		let count = 0;
		for (const node of data.nodes) {
			if (node.type !== 'file' || !/\.md$/i.test(node.file)) continue;
			const key = fileNodeKey(node.file, node.subpath);
			if (key in out) continue;
			if (count >= MAX_EXPANDED_NOTES) break;
			let content = rawCache.get(node.file);
			if (content === undefined) {
				const target = this.app.vault.getAbstractFileByPath(node.file);
				if (!(target instanceof TFile)) continue;
				try {
					content = await this.app.vault.cachedRead(target);
					rawCache.set(node.file, content);
				} catch {
					continue;
				}
			}
			const extracted = node.subpath?.startsWith('#')
				? extractSubpathSection(content, node.subpath.slice(1))
				: content;
			out[key] = extracted.length > MAX_NOTE_BYTES ? `${extracted.slice(0, MAX_NOTE_BYTES)}\n...` : extracted;
			count++;
		}
		return out;
	}

	private async pickAvailableOutputPath(canvasFile: TFile, suffix: string, ext: string): Promise<string> {
		const configured = this.settings.outputFolder.trim().replace(/^\/+|\/+$/g, '');
		const folder = configured || (canvasFile.parent?.path ?? '');
		const prefix = folder && folder !== '/' ? `${folder}/` : '';
		const base = `${canvasFile.basename}-${suffix}`;
		let candidate = normalizePath(`${prefix}${base}.${ext}`);
		let counter = 1;
		while (
			counter <= 999 &&
			(this.app.vault.getAbstractFileByPath(candidate) !== null || (await this.app.vault.adapter.exists(candidate)))
		) {
			candidate = normalizePath(`${prefix}${base} ${counter}.${ext}`);
			counter++;
		}
		return candidate;
	}

	private async ensureFolder(filePath: string): Promise<void> {
		const slash = filePath.lastIndexOf('/');
		if (slash <= 0) return;
		const dir = filePath.slice(0, slash);
		const parts = dir.split('/');
		let current = '';
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(current)) {
				try {
					await this.app.vault.createFolder(current);
				} catch {
					// Folder may already exist on disk.
				}
			}
		}
	}

	private async writeTextExport(canvasFile: TFile, suffix: string, ext: string, content: string): Promise<string | null> {
		if (this.disposed) return null;
		const outPath = await this.pickAvailableOutputPath(canvasFile, suffix, ext);
		if (this.disposed) return null;
		await this.ensureFolder(outPath);
		if (this.disposed) return null;
		await this.app.vault.create(outPath, content);
		return outPath;
	}

	private async writeBinaryExport(canvasFile: TFile, suffix: string, ext: string, bytes: Uint8Array): Promise<string | null> {
		if (this.disposed) return null;
		const outPath = await this.pickAvailableOutputPath(canvasFile, suffix, ext);
		if (this.disposed) return null;
		await this.ensureFolder(outPath);
		if (this.disposed) return null;
		const buffer = new ArrayBuffer(bytes.byteLength);
		new Uint8Array(buffer).set(bytes);
		await this.app.vault.createBinary(outPath, buffer);
		return outPath;
	}
}

function extractSubpathSection(markdown: string, rawSubpath: string): string {
	const cleaned = rawSubpath.trim();
	if (!cleaned) return markdown;
	const lines = markdown.replace(/\r\n/g, '\n').split('\n');
	// Block reference: #^block-id
	if (cleaned.startsWith('^')) {
		const blockTag = cleaned.toLowerCase();
		const idx = lines.findIndex((l) => l.trim().toLowerCase().endsWith(blockTag));
		if (idx < 0) return markdown;
		let start = idx;
		while (start > 0 && (lines[start - 1] ?? '').trim() !== '') start--;
		let end = idx + 1;
		while (end < lines.length && (lines[end] ?? '').trim() !== '') end++;
		return lines.slice(start, end).join('\n');
	}
	// Support nested heading chains (#Parent#Child) by narrowing sequentially.
	const segments = cleaned.split('#').map((s) => s.trim().toLowerCase()).filter(Boolean);
	let current = lines;
	for (const target of segments) {
		let start = -1;
		let startLevel = 0;
		let end = current.length;
		for (let i = 0; i < current.length; i++) {
			const match = /^(#{1,6})\s+(.+?)\s*$/.exec(current[i] ?? '');
			if (!match) continue;
			const level = match[1]?.length ?? 1;
			const title = (match[2] ?? '').trim().toLowerCase();
			if (start < 0) {
				if (title === target) {
					start = i;
					startLevel = level;
				}
			} else if (level <= startLevel) {
				end = i;
				break;
			}
		}
		if (start < 0) return current.join('\n');
		current = current.slice(start, end);
	}
	return current.join('\n');
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
