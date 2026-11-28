import { PluginSettingTab, type SettingDefinitionItem } from 'obsidian';
import { sponsorsSettingItems } from './license/github-obsidian';
import { helloSettingItems } from './hello/settings';
import type CanvasDeckExportPlugin from './main';
import type { OutlineOrderMode } from './order';
import type { SlideLayout } from './deck-render';
import type { ExportTheme, TileOrientation, TilePaperSize } from './svg-render';
import { PRO_UI } from './pro';

export interface CanvasDeckExportSettings {
	outputFolder: string;
	orderMode: OutlineOrderMode;
	theme: ExportTheme;
	pngScale: number;
	includeUnframed: boolean;
	expandEmbeddedNotes: boolean;
	slideLayout: SlideLayout;
	tilePaperSize: TilePaperSize;
	tileOrientation: TileOrientation;
	tileColumns: number;
	brandHeader: string;
	brandFooter: string;
}

export const DEFAULT_SETTINGS: CanvasDeckExportSettings = {
	outputFolder: '',
	orderMode: 'position',
	theme: 'light',
	pngScale: 2,
	includeUnframed: true,
	expandEmbeddedNotes: true,
	slideLayout: 'hybrid',
	tilePaperSize: 'a4',
	tileOrientation: 'landscape',
	tileColumns: 2,
	brandHeader: '',
	brandFooter: '',
};

/** Normalizes saved settings so malformed or missing keys never break the plugin. */
export function normalizeSettings(saved: Partial<CanvasDeckExportSettings> | null | undefined): CanvasDeckExportSettings {
	const s = (saved ?? {}) as Record<string, unknown>;
	const rawFolder = typeof s.outputFolder === 'string' ? s.outputFolder.slice(0, 240) : '';
	const orderMode: OutlineOrderMode = s.orderMode === 'flow' ? 'flow' : 'position';
	const theme: ExportTheme = s.theme === 'dark' ? 'dark' : 'light';
	const pngScale = s.pngScale === 1 || s.pngScale === '1' ? 1 : 2;
	const includeUnframed = s.includeUnframed !== false;
	const expandEmbeddedNotes = s.expandEmbeddedNotes !== false;
	const slideLayout: SlideLayout = s.slideLayout === 'cards' || s.slideLayout === 'diagram' ? s.slideLayout : 'hybrid';
	const tilePaperSize: TilePaperSize = s.tilePaperSize === 'letter' ? 'letter' : 'a4';
	const tileOrientation: TileOrientation = s.tileOrientation === 'portrait' ? 'portrait' : 'landscape';
	const parsedCols = typeof s.tileColumns === 'number' ? s.tileColumns : Number(s.tileColumns);
	const tileColumns = Number.isFinite(parsedCols) ? Math.max(1, Math.min(6, Math.round(parsedCols))) : DEFAULT_SETTINGS.tileColumns;
	const brandHeader = typeof s.brandHeader === 'string' ? s.brandHeader.slice(0, 120) : '';
	const brandFooter = typeof s.brandFooter === 'string' ? s.brandFooter.slice(0, 120) : '';

	return {
		outputFolder: rawFolder,
		orderMode,
		theme,
		pngScale,
		includeUnframed,
		expandEmbeddedNotes,
		slideLayout,
		tilePaperSize,
		tileOrientation,
		tileColumns,
		brandHeader,
		brandFooter,
	};
}

export class CanvasDeckExportSettingTab extends PluginSettingTab {
	declare plugin: CanvasDeckExportPlugin;

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [...this.productSettingDefinitions(), ...helloSettingItems()];
	}

	productSettingDefinitions(): SettingDefinitionItem[] {
		const p = this.plugin;
		return [
			{
				name: 'Output folder',
				desc: 'Vault folder for exported files. Leave empty to save beside the source canvas.',
				control: { type: 'text', key: 'outputFolder', defaultValue: '' },
			},
			{
				name: 'Node and slide order',
				desc: 'Order cards and frames by board position or by directed edge flow.',
				control: {
					type: 'dropdown',
					key: 'orderMode',
					options: { position: 'Board position (top to bottom)', flow: 'Edge flow (topological)' },
					defaultValue: 'position',
				},
			},
			{
				name: 'Export theme',
				desc: 'Color palette for SVG, PNG, slide decks and tiled print pages.',
				control: {
					type: 'dropdown',
					key: 'theme',
					options: { light: 'Light', dark: 'Dark' },
					defaultValue: 'light',
				},
			},
			{
				name: 'PNG pixel scale',
				desc: 'Resolution multiplier for local PNG rasterization.',
				control: {
					type: 'dropdown',
					key: 'pngScale',
					options: { '1': '1x standard', '2': '2x high resolution' },
					defaultValue: '2',
				},
			},
			{
				name: 'Include unframed notes',
				desc: 'Add cards outside any group to a trailing slide or outline section.',
				control: { type: 'toggle', key: 'includeUnframed', defaultValue: true },
			},
			{
				type: 'group',
				heading: 'Pro deck and print options',
				items: [
					{
						name: 'Slide layout',
						desc: 'Show the frame diagram, structured cards, or both side by side. Pro.',
						control: {
							type: 'dropdown',
							key: 'slideLayout',
							options: { hybrid: 'Diagram and cards', cards: 'Cards only', diagram: 'Diagram only' },
							defaultValue: 'hybrid',
						},
					},
					{
						name: 'Expand embedded notes',
						desc: 'Read linked Markdown notes from the vault and expand their content inside slides. Pro.',
						control: { type: 'toggle', key: 'expandEmbeddedNotes', defaultValue: true },
					},
					{
						name: 'Poster paper size',
						desc: 'Page size for multi-page vector print tiling. Pro.',
						control: {
							type: 'dropdown',
							key: 'tilePaperSize',
							options: { a4: 'A4', letter: 'US Letter' },
							defaultValue: 'a4',
						},
					},
					{
						name: 'Poster orientation',
						desc: 'Page orientation for tiled print pages. Pro.',
						control: {
							type: 'dropdown',
							key: 'tileOrientation',
							options: { landscape: 'Landscape', portrait: 'Portrait' },
							defaultValue: 'landscape',
						},
					},
					{
						name: 'Poster tile columns',
						desc: 'Number of horizontal vector pages across the canvas width (1 to 6). Pro.',
						control: {
							type: 'dropdown',
							key: 'tileColumns',
							options: { '1': '1 column', '2': '2 columns', '3': '3 columns', '4': '4 columns', '5': '5 columns', '6': '6 columns' },
							defaultValue: '2',
						},
					},
					{
						name: 'Slide header text',
						desc: 'Custom branded header shown at the top of each exported slide and print tile. Pro.',
						control: { type: 'text', key: 'brandHeader', defaultValue: '' },
					},
					{
						name: 'Slide footer text',
						desc: 'Custom branded footer shown at the bottom of each exported slide and print tile. Pro.',
						control: { type: 'text', key: 'brandFooter', defaultValue: '' },
					},
				],
			},
			...sponsorsSettingItems(p.pro!, PRO_UI),
		];
	}

	getControlValue(key: string): unknown {
		const s = this.plugin.settings;
		if (key === 'pngScale') return String(s.pngScale);
		if (key === 'tileColumns') return String(s.tileColumns);
		return (s as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		await this.plugin.updateSetting(key, value);
	}
}
