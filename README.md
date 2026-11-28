# Canvas Deck Export

Turn any `.canvas` board into a clean local SVG diagram, PNG image, linear Markdown outline, or (with Pro) an ordered frame-to-slide HTML and print-ready PDF presentation deck or vector multi-page print poster.

Obsidian Canvas works well for spatial notes, architecture diagrams, and lecture plans. Built-in image export produces one flat bitmap that blurs when zoomed and cannot be split into pages or presented as slides. Canvas Deck Export reads `.canvas` JSON directly inside Obsidian and writes local output files with no external conversion service and no account required for free exports.

## Features

### Single-page SVG and PNG diagram export

Export any `.canvas` board to a standalone vector `.svg` file or a `.png` image rasterized locally in Obsidian. Groups render as labeled frames, directed edges draw smooth curves with arrowheads and label badges, and text, file, and link cards keep their colors and wrapping.

Open SVG files in any browser or vector editor without losing sharpness. PNG export uses local Canvas2D rasterization with selectable 1x or 2x pixel scale and automatic dimension clamping for large boards. Both light and dark color palettes are included.

<img src="https://raw.githubusercontent.com/theluckystrike/canvas-deck-export/HEAD/docs/svg-png-export.png" alt="A canvas board exported as a standalone vector SVG diagram with labeled groups, cards and directed edges" width="720">

### Linear Markdown outline ordered by position or edge flow

Convert a visual `.canvas` board into a structured Markdown document with one command. Choose between two deterministic ordering modes in Settings.

Board position orders cards and frames top to bottom and left to right, grouping cards on the same horizontal row. Edge flow runs a topological sort along directed edges so prerequisite cards appear before downstream cards, even when they sit lower on the board. If your board contains cycles, the sorter breaks them deterministically by in-degree and position so it never loops.

Groups become H2 sections, text cards keep their Markdown body, file cards render as wikilinks with subpaths preserved, link cards render as Markdown links, and outgoing edges appear as relationship bullets. Cards outside any group can optionally be collected into a trailing "Unframed notes" section.

<img src="https://raw.githubusercontent.com/theluckystrike/canvas-deck-export/HEAD/docs/markdown-outline.png" alt="A linear Markdown outline generated from canvas frames with headings, wikilinks and directed edge bullets" width="720">

### Ordered frame-to-slide HTML and print-ready PDF decks (Pro)

Turn each canvas group into an individual presentation slide in a single self-contained `.html` file. Open the file in any browser to present immediately with keyboard navigation: Right Arrow, Space, or Page Down moves forward, Left Arrow or Page Up moves back, Home and End jump to the ends, `G` toggles the slide overview grid, and `P` opens the print dialog.

Every exported deck includes dedicated `@media print` and `@page` rules so printing to PDF places one slide on each page without navigation bars or awkward page splits. Choose between three slide layouts in Settings: "Diagram and cards" (visual frame diagram beside structured cards), "Cards only", or "Diagram only".

<img src="https://raw.githubusercontent.com/theluckystrike/canvas-deck-export/HEAD/docs/slide-deck-pro.png" alt="A self-contained HTML presentation deck showing a canvas group rendered as a slide with keyboard controls and print PDF support" width="720">

### Vector multi-page print tiling, embedded note expansion, and branding (Pro)

Large architecture diagrams and research maps rarely fit on one sheet of paper. Pro multi-page print tiling divides your board into an ordered grid of cropped vector SVG pages (`R1C1`, `R1C2`, and so on) with selectable A4 or US Letter paper size, horizontal or vertical page orientation, and 1 to 6 tile columns. Open the exported `.html` file and print directly to a physical printer or multi-page PDF.

Pro also reads linked Markdown notes referenced by file cards in your vault and expands their headings, lists, paragraphs, and code blocks inside slides with safe HTML escaping. Add custom header and footer text in Settings to brand every slide and print tile with a project name, course title, or date.

<img src="https://raw.githubusercontent.com/theluckystrike/canvas-deck-export/HEAD/docs/tiled-print-pro.png" alt="A multi-page vector tiled print layout splitting a wide canvas into crisp A4 pages with custom header and footer text" width="720">

## Install

Use Obsidian 1.13.4 or a later version. For a manual install, download `main.js`, `manifest.json`, and `styles.css` from the same release. Create a `canvas-deck-export` folder inside the `.obsidian/plugins` folder of your vault and copy the three files into it. Reload Obsidian and turn on Canvas Deck Export under Community plugins.

## Usage

1. Open any `.canvas` file, select the presentation icon in the left ribbon, or right-click a `.canvas` file in the file explorer and pick "Export canvas...".
2. Choose a format: SVG diagram, PNG image, Markdown outline (free), or Slide deck HTML / print PDF and Multi-page tiled print PDF (Pro).
3. Select "Export". Output files are saved next to the source canvas or in the configured output folder.
4. Open exported `.html` decks or tiled print pages in any browser to present or save as PDF.

Every action is also available in the command palette with no default hotkeys.

<img src="https://raw.githubusercontent.com/theluckystrike/canvas-deck-export/HEAD/docs/canvas-deck-export.gif" alt="Exporting a canvas board to SVG, Markdown outline, and a Pro presentation slide deck" width="720">

## Settings

The free settings control where files go and how diagrams render: Output folder (empty saves beside the source canvas), Node and slide order (board position or edge flow), Export theme (Light or Dark), PNG pixel scale (1x or 2x), and Include unframed notes.

The Pro deck and print group controls Slide layout, Expand embedded notes, Poster paper size (A4 or US Letter), Poster orientation, Poster tile columns (1 to 6), Slide header text, and Slide footer text. The Pro section below holds the GitHub Sponsors link and optional GitHub sign-in.

After a minor or major update, this plugin opens one What's new tab in the background. The tab and settings card suggest other NoteMods plugins and Zovo Chat and link to notemods.com for feedback ([privacy](https://notemods.com/privacy/)). The tab sends no data. Turn the tab off in Settings.

## FAQ

Does the plugin change my `.canvas` files or vault notes?

No. Canvas Deck Export only reads `.canvas` files and, when Pro note expansion is on, reads linked `.md` notes. It writes only new export files (`-diagram.svg`, `-diagram.png`, `-outline.md`, `-deck.html`, or `-tiles.html`).

What happens if my canvas has cycles in its arrows?

In edge-flow mode, the topological sorter breaks cycles deterministically by lowest in-degree and board position. Export always finishes cleanly without hanging.

What happens if my canvas has no group frames when I export a slide deck?

All cards are placed onto Slide 1 in your chosen order so the deck still opens and prints cleanly.

Can I use the free features completely offline?

Yes. SVG, PNG, and Markdown outline exports run locally with zero network requests and no account.

How do I save a slide deck or tiled poster as a PDF?

Open the exported `.html` file in Chrome, Safari, Firefox, or Edge, then select "Print / PDF" (or press `P`) and choose "Save as PDF". The embedded print rules handle page breaks automatically.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $5 a month or more, or $15 once. A total payment of $15 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=canvas-deck-export&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Canvas Deck Export makes no network requests. Sign in uses the GitHub device flow. Canvas Deck Export sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Canvas Deck Export sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.

## More tools from the same developer

If you also use Visual Studio Code, browse [145 offline VS Code extensions that each do one job](https://vscode.zovo.one/).

## Support

Report bugs or request features on the GitHub issue tracker for this repository. Include your Obsidian version, a small anonymized `.canvas` snippet if possible, and the steps to reproduce the issue.
