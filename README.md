# Pure EPUB

A distraction-free EPUB and ebook reader for Obsidian inspired by Apple Books, Readest, and Kindle — open `.epub` books directly in a tab with original publisher typography, two-page spreads, custom themes, immersive focus mode, manuscript proofreading tools, daily reading goals and stats, and optional desktop-only AI reading tools.

[![Buy me a coffee](assets/buy-me-a-coffee.svg)](https://buymeacoffee.com/stevesorensen)

![Pure EPUB two-page spread showing chapter ornament, original publisher serif typography, and minimal reading footer](assets/two-page-spread.png)

## Quick Navigation

- [Installation](#installation)
- [Built for Authors Writing in Obsidian](#built-for-authors-writing-in-obsidian)
- [Reading Experience & Floating HUD](#reading-experience--floating-hud)
- [Appearance & Custom Themes (`Aa`)](#appearance--custom-themes-aa)
- [Table of Contents & Current Position](#table-of-contents--current-position)
- [Reading Goals, Statistics & Continue Reading Library](#reading-goals-statistics--continue-reading-library)
- [Desktop-Only Pure EPUB AI (BYO API Key)](#desktop-only-pure-epub-ai-byo-api-key)
- [Import EPUB from File System](#import-epub-from-file-system)
- [Command Palette Reference](#command-palette-reference)
- [Navigation & Keyboard Shortcuts](#navigation--keyboard-shortcuts)
- [Settings Reference](#settings-reference)
- [Feedback, Support & Contributing](#feedback-support--contributing)

## Installation

1. Open Obsidian and go to **Settings → Community plugins** (turn on Community plugins if needed).
2. Click **Browse**, search for **Pure EPUB**, and click **Install**.
3. Click **Enable**. Any `.epub` file in your vault now opens directly in Pure EPUB.

> **Tip:** If you have another EPUB plugin installed, disable it first so Pure EPUB handles `.epub` files cleanly.

## Built for Authors Writing in Obsidian

If you write, outline, and compile manuscripts in Obsidian, Pure EPUB closes the loop between drafting and publishing. Drop your exported `.epub` into your vault and proofread it right next to your chapter notes — no switching to external previewers required:

- **Verify real formatting:** Inspect cover art, part dividers, ornamental illustrations, drop caps, epigraphs, and embedded `@font-face` fonts exactly as readers will see them.
- **Audit your Table of Contents:** Confirm part and chapter nesting, front matter, and page flow at a glance.
- **Test across reading environments:** Switch between Auto, Paper, Sepia, Dark, and Custom themes, 1-page / 2-page spreads, and font sizes to catch layout issues before publishing.

![Full-bleed book cover and floating frosted-glass HUD](assets/cover-hud.png)

## Reading Experience & Floating HUD

All menus stay out of the way while you read. Click the center of the page or hover the top edge to reveal the floating frosted-glass HUD and bottom chapter scrubber; hover the left or right margins for subtle page-turn chevrons.

- **Minimal reading footer:** Displays estimated time and pages left in the chapter alongside book-wide progress (toggleable anytime in `Aa`).
- **Immersive Focus Mode:** Click the expand icon in the top-right HUD (or run **Pure EPUB: Toggle Immersive Focus Mode**) to hide surrounding Obsidian chrome for distraction-free reading.
- **Chapter scrubber:** Drag the floating bottom progress bar to jump across pages in the current chapter and track overall book completion.

![Floating frosted-glass HUD and bottom chapter progress scrubber over a two-page spread](assets/hud-scrubber.png)

## Appearance & Custom Themes (`Aa`)

Pure EPUB starts at each book's native defaults so publisher typography shines. Open `Aa` (or press `A`) to customize:

- **Themes:** Switch between **Auto**, **Paper**, **Sepia**, **Dark**, or **Custom** (with custom background and text color pickers).
- **Reading Mode & Spreads:** Toggle **Paginated** or **Scrolled** mode, and choose **Auto Spread**, **1 Page**, or **2 Pages**.
- **Typography & Spacing:** Adjust font family (including **Book Default**), font size, line height, paragraph spacing, page margins, and **Reading Footer** visibility — with one-click **Reset to Book Defaults**.

![Appearance and typography controls popover](assets/appearance-controls.png)

## Table of Contents & Current Position

Slide open the Table of Contents (`T` or the top-left TOC button) to view book cover art, title, author, indented parts and chapters, book-wide page numbers, and an inline **Current Position** row that scrolls straight to where you are.

![Table of Contents drawer with cover art, author, indented chapters, page numbers, and Current Position](assets/table-of-contents.png)

## Reading Goals, Statistics & Continue Reading Library

Click the book icon in the left ribbon (or run **Pure EPUB: Open Reading Goals & Library**) to open your reading hub:

- **Daily Reading Goal & Streaks:** Track active reading minutes against a customizable daily goal, follow your weekly streak strip, and watch your all-time record.
- **Continue Reading Shelf:** Jump straight back into recent books with cover thumbnails and completion progress bars.
- **Reading Statistics & Heatmap:** Review **Week / Month / Year** reading totals and daily averages alongside a yearly activity heatmap. Active reading time pauses automatically when you step away, and all stats stay 100% local in your vault.

![Reading Goals progress arc, weekly streak strip, Continue Reading shelf, and Reading Statistics](assets/reading-goals.png)

## Desktop-Only Pure EPUB AI (BYO API Key)

Configure your own API key in **Settings → Pure EPUB** (**Google Gemini**, **OpenAI**, or **Anthropic**, with live model discovery). AI controls stay hidden on mobile and remain hidden on desktop until an API key is configured.

- **Chapter-aware reading companion:** Launch **Pure EPUB AI** from the reader HUD with editable built-in skills — including **Summarize Chapter**, **Key Concepts & Mental Models**, **Build Mind Map Outline**, **Discussion & Reflection Questions**, **Explain Simply**, and **Extract Key Insights & Quotes** — plus custom prompts.
- **Actionable outputs:** One-click **Copy**, **Save to Book Note**, or **Open in Pure Node** to turn a chapter outline directly into a visual mind map.

## Import EPUB from File System

Import one or more `.epub` files directly into your vault from the Home view (**Import EPUB**), the reader top HUD, or the Command Palette on both desktop and mobile, with a configurable destination folder in plugin settings.

## Command Palette Reference

| Command | Description |
| :--- | :--- |
| **Pure EPUB: Open Reading Goals & Library** | Opens the Reading Goals, Continue Reading shelf, and Reading Statistics home view |
| **Pure EPUB: Import EPUB from file system** | Imports one or more `.epub` files into your configured vault folder |
| **Pure EPUB: Toggle Table of Contents** | Opens or closes the Table of Contents drawer in the active reader |
| **Pure EPUB: Toggle Appearance & Typography** | Opens or closes the `Aa` appearance and typography popover |
| **Pure EPUB: Toggle Immersive Focus Mode** | Hides or restores surrounding Obsidian workspace chrome while reading |
| **Pure EPUB: Reset Typography to Book Defaults** | Restores the active book's original publisher typography and spacing |

## Navigation & Keyboard Shortcuts

| Action | Shortcut / Gesture |
| :--- | :--- |
| Next / Previous page | `→` / `←`, `Space` / `Shift+Space`, `PageDown` / `PageUp`, mouse wheel, or click left/right edge |
| Show / Hide HUD | Click center of page or hover top edge |
| Table of Contents | `T` |
| Appearance & Typography | `A` |
| Dismiss panels / HUD | `Esc` |

## Settings Reference

| Setting | Purpose |
| :--- | :--- |
| **Import Folder** | Vault destination folder for books imported via **Import EPUB** |
| **Daily Reading Goal** | Target reading minutes per day tracked in Reading Goals & Library |
| **Appearance Defaults** | Default theme (`Auto`, `Paper`, `Sepia`, `Dark`, `Custom`), layout (`Paginated`/`Scrolled`), spread (`Auto`/`1 Page`/`2 Pages`), typography, and footer visibility |
| **AI Power Features (Desktop-Only)** | Choose AI provider (**Google Gemini**, **OpenAI**, or **Anthropic**), enter your API key, pick a model, and customize editable AI skills |

## Feedback, Support & Contributing

Have an idea for a new feature or found an EPUB that doesn't render quite right? Open an issue in this repository's **Issues** tab with details (and if possible, a screenshot or the EPUB version).

**Pull requests are not accepted.** To keep the codebase consistent and maintainable, outside pull requests are closed automatically. Please share ideas and improvements as feature requests in **Issues** instead.

---

**More from the Pure suite:** Pair Pure EPUB with [**Pure Tasks**](https://github.com/SteveSorensen/obsidian-pure-tasks) (plain-text YAML task manager with Kanban boards, Pomodoro timer, and shopping lists) and [**Pure Node**](https://github.com/SteveSorensen/obsidian-pure-node) (MindNode-style visual mind mapping on plain Markdown).
All three plugins work standalone in any Obsidian vault and connect automatically when installed together.

**Search keywords:** Obsidian EPUB reader, ebook reader, e-book reader, book reader, Apple Books, Readest, Kindle, Calibre, two-page spread, paginated reader, manuscript proofreading, author previewer, reading tracker, reading goals, reading statistics, reading streak.
