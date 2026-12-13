# Pure EPUB for Obsidian

A clean, Apple Books & Readest-inspired EPUB reader for Obsidian that opens `.epub` files directly in a tab and respects publisher `.css`, embedded `@font-face` fonts, and images.

## Features

- **Full Publisher CSS & Fonts:** Inlines book stylesheets and embeds fonts/images as `data:` URIs to bypass Obsidian's `blob:` CSP restrictions.
- **Distraction-Free Canvas:** All chrome is hidden by default. Click the center of the page or hover the top edge to reveal the floating HUD; hover the left/right margins for subtle page-turn chevrons.
- **Apple Books / Readest Typography Controls (`Aa`):** Starts at Book Defaults; optionally tune Theme (Auto, Paper, Sepia, Dark, Black), Paginated / Scrolled layout, 1-Page / 2-Page Auto Spread, Font Family, Font Size, Line Height, Paragraph Spacing, and Page Margins, with one-click reset.
- **Navigation:** `←` / `→`, `Space` / `Shift+Space`, `PageUp` / `PageDown`, mouse wheel, edge clicks, Table of Contents drawer (`T`), Appearance popover (`A`), `Esc` to hide UI.
- **Position Memory:** Automatically saves your chapter and page progress per `.epub` file.

## Install into a Vault

1. Build the plugin:
   ```bash
   npm install
   npm run build
   ```
2. Deploy to any Obsidian vault:
   ```bash
   npm run deploy -- "/path/to/YourVault"
   ```
   *(Or manually copy `main.js`, `manifest.json`, and `styles.css` into `<YourVault>/.obsidian/plugins/pure-epub/`.)*
3. In Obsidian, disable any other `.epub` plugin, reload Community plugins, and enable **Pure EPUB**.

## Releasing for Obsidian Community Plugins

Tag releases with the exact version from `manifest.json` (no `v` prefix, e.g. `1.0.0`) and attach `main.js`, `manifest.json`, and `styles.css` as release assets.
