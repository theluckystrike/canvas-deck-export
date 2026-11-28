import { Modal, Setting, type App, type TFile } from 'obsidian';
import type CanvasDeckExportPlugin from './main';
import type { ExportFormat } from './main';
import { PRO_UI } from './pro';

interface FormatChoice {
	id: ExportFormat;
	label: string;
	pro: boolean;
}

const FORMAT_CHOICES: readonly FormatChoice[] = [
	{ id: 'svg', label: 'SVG diagram (.svg) - Free', pro: false },
	{ id: 'png', label: 'PNG image (.png) - Free', pro: false },
	{ id: 'markdown', label: 'Markdown outline (.md) - Free', pro: false },
	{ id: 'deck', label: 'Slide deck HTML / print PDF (.html) - Pro', pro: true },
	{ id: 'tiles', label: 'Multi-page tiled print PDF (.html) - Pro', pro: true },
];

export class CanvasExportModal extends Modal {
	private readonly plugin: CanvasDeckExportPlugin;
	private readonly files: TFile[];
	private readonly onDismiss?: () => void;
	private selectedPath: string;
	private selectedFormat: ExportFormat;
	private proCardEl: HTMLElement | null = null;
	private exportBtn: HTMLButtonElement | null = null;
	private unsubscribePro: (() => void) | null = null;

	constructor(app: App, plugin: CanvasDeckExportPlugin, files: TFile[], initialFile: TFile | null, onDismiss?: () => void) {
		super(app);
		this.plugin = plugin;
		this.files = files;
		this.onDismiss = onDismiss;
		this.selectedPath = initialFile?.path ?? files[0]?.path ?? '';
		this.selectedFormat = 'svg';
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle('Export canvas');

		if (this.files.length === 0) {
			contentEl.createEl('p', {
				cls: 'cde-modal-summary',
				text: 'No canvas files found in this vault. Create a .canvas file first.',
			});
			return;
		}

		contentEl.createEl('p', {
			cls: 'cde-modal-summary',
			text: 'Export locally with zero network calls. Choose a canvas file and output format.',
		});

		new Setting(contentEl)
			.setName('Canvas file')
			.setDesc('Source board to export.')
			.addDropdown((dd) => {
				for (const f of this.files) {
					dd.addOption(f.path, f.path);
				}
				dd.setValue(this.selectedPath);
				dd.onChange((val) => {
					this.selectedPath = val;
				});
			});

		new Setting(contentEl)
			.setName('Export format')
			.setDesc('Free formats work offline with no license. Pro formats unlock slide decks and vector print tiling.')
			.addDropdown((dd) => {
				for (const choice of FORMAT_CHOICES) {
					dd.addOption(choice.id, choice.label);
				}
				dd.setValue(this.selectedFormat);
				dd.onChange((val) => {
					this.selectedFormat = val as ExportFormat;
					this.refreshProState();
				});
			});

		this.proCardEl = contentEl.createDiv({ cls: 'cde-pro-card' });
		this.renderProCard();

		const actions = contentEl.createDiv({ cls: 'cde-modal-actions' });
		const cancelBtn = actions.createEl('button', { text: 'Cancel' });
		cancelBtn.addEventListener('click', () => this.close());

		const exportBtn = actions.createEl('button', { cls: 'mod-cta', text: 'Export' });
		this.exportBtn = exportBtn;
		exportBtn.addEventListener('click', () => {
			const file = this.files.find((f) => f.path === this.selectedPath);
			if (!file) return;
			const format = this.selectedFormat;
			this.close();
			void this.plugin.exportCanvasFile(file, format);
		});

		this.unsubscribePro?.();
		this.unsubscribePro = this.plugin.pro?.onChange(() => this.refreshProState()) ?? null;
		this.refreshProState();
	}

	onClose(): void {
		this.unsubscribePro?.();
		this.unsubscribePro = null;
		this.contentEl.empty();
		this.proCardEl = null;
		this.exportBtn = null;
		this.onDismiss?.();
	}

	private renderProCard(): void {
		const card = this.proCardEl;
		if (!card) return;
		card.empty();

		const titleRow = card.createDiv({ cls: 'cde-pro-card-title' });
		titleRow.appendText('Canvas Deck Export Pro');
		titleRow.createSpan({ cls: 'cde-badge-pro', text: 'Pro' });

		card.createEl('p', {
			cls: 'cde-pro-card-desc',
			text: `${PRO_UI.proSummary} ${PRO_UI.priceText}`,
		});

		const buttons = card.createDiv({ cls: 'cde-pro-card-actions' });
		const buyBtn = buttons.createEl('button', { cls: 'mod-cta', text: 'Upgrade to Pro' });
		buyBtn.addEventListener('click', () => {
			this.plugin.openProUpgrade();
		});

		const settingsBtn = buttons.createEl('button', { text: 'Open Pro settings' });
		settingsBtn.addEventListener('click', () => {
			this.close();
			this.plugin.openPluginSettings();
		});
	}

	private refreshProState(): void {
		const isPro = this.plugin.pro?.isPro() ?? false;
		const choice = FORMAT_CHOICES.find((c) => c.id === this.selectedFormat);
		const needsPro = Boolean(choice?.pro && !isPro);

		if (this.proCardEl) {
			this.proCardEl.toggleClass('cde-hidden', !needsPro);
		}
		if (this.exportBtn) {
			this.exportBtn.textContent = needsPro ? 'Export (Pro required)' : 'Export';
		}
	}
}
