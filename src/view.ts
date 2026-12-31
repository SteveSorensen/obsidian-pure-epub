import { FileView, Platform, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import { EpubBook } from "./epub";
import { isPureAiEnabled } from "./aiKit/pureAiCore";
import { PureEpubAiModal } from "./epubAiModal";
import { buildChapterSrcdoc, buildOverrideCss, resolveThemePalette } from "./reader-frame";
import {
  ColumnMode,
  DEFAULT_SETTINGS,
  FONT_PRESET_STACKS,
  FontPreset,
  ReaderLayout,
  ReaderTheme,
  TocItem
} from "./types";
import type EPUBViewerPlugin from "./main";

type FrameToHostMessage =
  | { type: "metrics"; currentPage: number; totalPages: number; progress: number }
  | { type: "chapter-next" }
  | { type: "chapter-prev" }
  | { type: "toggle-hud" }
  | { type: "navigate-href"; path: string; fragment: string | null }
  | { type: "open-external"; url: string }
  | { type: "key"; key: string };

function parseFrameMessage(raw: unknown): FrameToHostMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.source !== "obsidian-pure-epub" || typeof rec.type !== "string") return null;

  switch (rec.type) {
    case "metrics":
      return {
        type: "metrics",
        currentPage: typeof rec.currentPage === "number" ? rec.currentPage : 0,
        totalPages: typeof rec.totalPages === "number" ? rec.totalPages : 1,
        progress: typeof rec.progress === "number" ? rec.progress : 0
      };
    case "chapter-next":
      return { type: "chapter-next" };
    case "chapter-prev":
      return { type: "chapter-prev" };
    case "toggle-hud":
      return { type: "toggle-hud" };
    case "navigate-href":
      if (typeof rec.path !== "string") return null;
      return {
        type: "navigate-href",
        path: rec.path,
        fragment: typeof rec.fragment === "string" ? rec.fragment : null
      };
    case "open-external":
      if (typeof rec.url !== "string") return null;
      return { type: "open-external", url: rec.url };
    case "key":
      if (typeof rec.key !== "string") return null;
      return { type: "key", key: rec.key };
    default:
      return null;
  }
}

interface CapacitorStatusBarPlugin {
  hide?: () => Promise<void> | void;
  show?: () => Promise<void> | void;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    Plugins?: {
      StatusBar?: CapacitorStatusBarPlugin;
    };
  };
}

export function setNativeStatusBarHidden(hidden: boolean): void {
  const capWin: CapacitorWindow = window;
  const statusBar = capWin.Capacitor?.Plugins?.StatusBar;
  if (!statusBar) return;
  try {
    const result = hidden ? statusBar.hide?.() : statusBar.show?.();
    if (result && typeof result.catch === "function") {
      void result.catch(() => {});
    }
  } catch {
    // Ignore when native StatusBar control is unavailable on this platform
  }
}

export const EPUB_VIEW_TYPE = "pure-epub-view";

export class EPUBViewerView extends FileView {
  private plugin: EPUBViewerPlugin;
  private book: EpubBook | null = null;
  private coverThumb: string | null = null;
  private spineIndex = 0;
  private chapterProgress = 0;
  private currentPage = 0;
  private totalPages = 1;

  private rootEl!: HTMLElement;
  private iframeEl!: HTMLIFrameElement;
  private topBarEl!: HTMLElement;
  private bottomBarEl!: HTMLElement;
  private readingFooterEl!: HTMLElement;
  private footerLeftEl!: HTMLElement;
  private footerRightEl!: HTMLElement;
  private titleEl!: HTMLElement;
  private subtitleEl!: HTMLElement;
  private pageInfoEl!: HTMLElement;
  private percentInfoEl!: HTMLElement;
  private scrubberEl!: HTMLInputElement;
  private tocDrawerEl!: HTMLElement;
  private tocCoverEl!: HTMLImageElement;
  private tocBookTitleEl!: HTMLElement;
  private tocBookAuthorEl!: HTMLElement;
  private tocListEl!: HTMLElement;
  private tocCurrentRowEl: HTMLButtonElement | null = null;
  private appearancePanelEl!: HTMLElement;
  private prevChevronEl!: HTMLButtonElement;
  private nextChevronEl!: HTMLButtonElement;
  private tocBtnEl!: HTMLButtonElement;
  private aaBtnEl!: HTMLButtonElement;

  private hudVisible = false;
  private tocOpen = false;
  private appearanceOpen = false;
  private immersiveMode = false;
  private focusBtnEl: HTMLButtonElement | null = null;
  private messageHandler: (e: MessageEvent) => void;
  private keyHandler: (e: KeyboardEvent) => void;
  private themeObserver: MutationObserver | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: EPUBViewerPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.messageHandler = this.onFrameMessage.bind(this);
    this.keyHandler = this.onKeyDown.bind(this);
  }

  getViewType(): string {
    return EPUB_VIEW_TYPE;
  }

  getDisplayText(): string {
    if (this.book?.metadata.title) return this.book.metadata.title;
    return this.file ? this.file.basename : "Pure EPUB";
  }

  getIcon(): string {
    return "book-open";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("ev-view-content", "brazzai-scope");

    // Prevent Obsidian Mobile's workspace horizontal swipe gesture from opening
    // the left/right sidebars while swiping pages or scrubbing inside Pure EPUB.
    const stopMobileDrawerSwipe = (e: TouchEvent) => {
      if (!Platform.isMobile && !document.body.classList.contains("is-mobile")) return;
      e.stopPropagation();
    };
    this.registerDomEvent(this.contentEl, "touchstart", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchmove", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchend", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchcancel", stopMobileDrawerSwipe, { passive: true });

    this.rootEl = this.contentEl.createDiv({ cls: "ev-root" });
    this.rootEl.setAttribute("tabindex", "0");

    // 1. Reading Stage (iframe fills 100%)
    const stageEl = this.rootEl.createDiv({ cls: "ev-stage" });
    this.iframeEl = stageEl.createEl("iframe", { cls: "ev-iframe" });
    this.iframeEl.setAttribute("sandbox", "allow-scripts allow-same-origin");

    // 2. Invisible hover trigger zones
    const topHoverZone = this.rootEl.createDiv({ cls: "ev-hover-top" });
    topHoverZone.addEventListener("mouseenter", () => this.showHudTemporary());

    const leftZone = this.rootEl.createDiv({ cls: "ev-edge-zone ev-edge-left" });
    this.prevChevronEl = leftZone.createEl("button", {
      cls: "ev-chevron",
      attr: { "aria-label": "Previous page", type: "button" }
    });
    setIcon(this.prevChevronEl, "chevron-left");
    this.prevChevronEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.prevPage();
    });

    const rightZone = this.rootEl.createDiv({ cls: "ev-edge-zone ev-edge-right" });
    this.nextChevronEl = rightZone.createEl("button", {
      cls: "ev-chevron",
      attr: { "aria-label": "Next page", type: "button" }
    });
    setIcon(this.nextChevronEl, "chevron-right");
    this.nextChevronEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.nextPage();
    });

    // 3. Floating Frosted-Glass Top Bar
    this.topBarEl = this.rootEl.createDiv({ cls: "ev-topbar" });
    const topLeft = this.topBarEl.createDiv({ cls: "ev-topbar-group" });
    this.tocBtnEl = topLeft.createEl("button", {
      cls: "ev-icon-btn",
      attr: { "aria-label": "Table of Contents", title: "Table of Contents (T)", type: "button" }
    });
    setIcon(this.tocBtnEl, "list");
    this.tocBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleToc();
    });

    const homeBtn = topLeft.createEl("button", {
      cls: "ev-icon-btn",
      attr: { "aria-label": "Reading Goals & Library", title: "Reading Goals & Library", type: "button" }
    });
    setIcon(homeBtn, "target");
    homeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.plugin.openHomeView();
    });

    const importBtn = topLeft.createEl("button", {
      cls: "ev-icon-btn",
      attr: { "aria-label": "Import EPUB", title: "Import EPUB from file system", type: "button" }
    });
    setIcon(importBtn, "folder-plus");
    importBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.plugin.importEpubFiles();
    });

    const topCenter = this.topBarEl.createDiv({ cls: "ev-topbar-title-wrap" });
    this.titleEl = topCenter.createDiv({ cls: "ev-book-title" });
    this.subtitleEl = topCenter.createDiv({ cls: "ev-chapter-subtitle" });

    const topRight = this.topBarEl.createDiv({ cls: "ev-topbar-group" });
    this.focusBtnEl = topRight.createEl("button", {
      cls: "ev-icon-btn",
      attr: { "aria-label": "Focus Mode", title: "Focus Mode (Hide Tab Bar)", type: "button" }
    });
    setIcon(this.focusBtnEl, "maximize");
    this.focusBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleImmersiveMode();
    });
    if (isPureAiEnabled(this.plugin.settings)) {
      const aiBtn = topRight.createEl("button", {
        cls: "ev-icon-btn",
        attr: { "aria-label": "Pure EPUB AI", title: "Pure EPUB AI (Summarize, Q&A, Mind Map)", type: "button" }
      });
      setIcon(aiBtn, "sparkles");
      aiBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.openAiAssistant();
      });
    }
    this.aaBtnEl = topRight.createEl("button", {
      cls: "ev-icon-btn ev-aa-btn",
      text: "Aa",
      attr: { "aria-label": "Appearance & Typography", title: "Appearance (A)", type: "button" }
    });
    this.aaBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleAppearance();
    });

    // 4. Floating Frosted-Glass Bottom Scrubber Bar
    this.bottomBarEl = this.rootEl.createDiv({ cls: "ev-bottombar" });
    const metaRow = this.bottomBarEl.createDiv({ cls: "ev-bottom-meta" });
    this.pageInfoEl = metaRow.createSpan({ cls: "ev-page-info", text: "" });
    this.percentInfoEl = metaRow.createSpan({ cls: "ev-percent-info", text: "0%" });

    this.scrubberEl = this.bottomBarEl.createEl("input", {
      cls: "ev-scrubber",
      attr: { type: "range", min: "0", max: "1000", value: "0", "aria-label": "Reading Progress" }
    });
    this.scrubberEl.addEventListener("input", () => {
      this.updateRangeFill(this.scrubberEl);
    });
    this.scrubberEl.addEventListener("change", () => {
      this.updateRangeFill(this.scrubberEl);
      this.onScrub(Number(this.scrubberEl.value) / 1000);
    });

    // 4b. Minimal Always-On Reading Footer (visible when HUD is hidden)
    this.readingFooterEl = this.rootEl.createDiv({ cls: "ev-reading-footer" });
    this.footerLeftEl = this.readingFooterEl.createSpan({ cls: "ev-footer-left", text: "" });
    this.footerRightEl = this.readingFooterEl.createSpan({ cls: "ev-footer-right", text: "" });

    // 5. Slide-over Table of Contents Drawer
    this.tocDrawerEl = this.rootEl.createDiv({ cls: "ev-toc-drawer" });
    const tocHeader = this.tocDrawerEl.createDiv({ cls: "ev-drawer-header" });
    const tocTitleGroup = tocHeader.createDiv({ cls: "ev-drawer-title-group" });
    this.tocCoverEl = tocTitleGroup.createEl("img", {
      cls: "ev-toc-cover",
      attr: { alt: "Book cover", hidden: "true" }
    });
    const tocMeta = tocTitleGroup.createDiv({ cls: "ev-drawer-meta" });
    this.tocBookTitleEl = tocMeta.createDiv({ cls: "ev-drawer-title", text: "Contents" });
    this.tocBookAuthorEl = tocMeta.createDiv({ cls: "ev-drawer-author", text: "" });

    const tocCloseBtn = tocHeader.createEl("button", {
      cls: "ev-icon-btn",
      attr: { "aria-label": "Close Contents", type: "button" }
    });
    setIcon(tocCloseBtn, "x");
    tocCloseBtn.addEventListener("click", () => this.setTocOpen(false));
    this.tocListEl = this.tocDrawerEl.createDiv({ cls: "ev-toc-list" });

    // 6. Apple Books / Readest Appearance Popover
    this.appearancePanelEl = this.rootEl.createDiv({ cls: "ev-appearance-panel" });
    this.buildAppearancePanel();

    // Global listeners
    window.addEventListener("message", this.messageHandler);
    this.rootEl.addEventListener("keydown", this.keyHandler);

    this.themeObserver = new MutationObserver(() => {
      if (this.plugin.settings.theme === "auto") {
        this.pushStyleUpdate();
      }
    });
    this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });

    this.applyChromeTheme();
  }

  public setImmersiveMode(enabled: boolean): void {
    const changed = this.immersiveMode !== enabled;
    this.immersiveMode = enabled;
    document.body.toggleClass("ev-immersive-mode", enabled);
    if (this.rootEl) {
      this.rootEl.toggleClass("is-immersive", enabled);
    }
    if (changed) {
      setNativeStatusBarHidden(enabled);
    }
    if (this.focusBtnEl) {
      this.focusBtnEl.empty();
      setIcon(this.focusBtnEl, enabled ? "minimize" : "maximize");
      this.focusBtnEl.toggleClass("is-active", enabled);
      this.focusBtnEl.setAttribute(
        "title",
        enabled ? "Exit Focus Mode" : "Focus Mode (Hide Tab Bar)"
      );
      this.focusBtnEl.setAttribute(
        "aria-label",
        enabled ? "Exit Focus Mode" : "Focus Mode"
      );
    }
  }

  public toggleImmersiveMode(): void {
    this.setImmersiveMode(!this.immersiveMode);
  }

  async onClose(): Promise<void> {
    this.setImmersiveMode(false);
    window.removeEventListener("message", this.messageHandler);
    this.rootEl?.removeEventListener("keydown", this.keyHandler);
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.book = null;
  }

  async onLoadFile(file: TFile): Promise<void> {
    try {
      const buffer = await this.app.vault.readBinary(file);
      this.book = new EpubBook(buffer);
      this.coverThumb = null;
      const displayTitle = this.book.metadata.title || file.basename;
      this.titleEl.setText(displayTitle);
      this.tocBookTitleEl.setText(displayTitle);
      this.tocBookAuthorEl.setText(this.book.metadata.creator || "");
      this.tocBookAuthorEl.toggleClass("is-empty", !this.book.metadata.creator);

      if (this.book.coverDataUri) {
        this.tocCoverEl.src = this.book.coverDataUri;
        this.tocCoverEl.removeAttribute("hidden");
        const coverUri = this.book.coverDataUri;
        void this.generateCoverThumb(coverUri).then((thumb) => {
          if (thumb && this.file?.path === file.path) {
            this.coverThumb = thumb;
            this.persistPosition();
          }
        });
      } else {
        this.tocCoverEl.removeAttribute("src");
        this.tocCoverEl.setAttribute("hidden", "true");
      }
      this.renderToc();

      const saved = this.plugin.getBookPosition(file.path);
      const startSpine = saved
        ? Math.max(0, Math.min(this.book.spine.length - 1, saved.spineIndex))
        : 0;
      const startProgress = saved ? saved.progress : 0;

      this.plugin.recordReadingActivity();
      this.loadChapter(startSpine, { initialProgress: startProgress });
    } catch (err) {
      this.contentEl.empty();
      const errBox = this.contentEl.createDiv({ cls: "ev-error" });
      errBox.createEl("h3", { text: "Could not open EPUB" });
      errBox.createEl("p", { text: err instanceof Error ? err.message : String(err) });
    }
  }

  async onUnloadFile(_file: TFile): Promise<void> {
    this.book = null;
  }

  public onExternalSettingsChanged(): void {
    this.applyChromeTheme();
    this.syncAppearanceControls();
  }

  public isReadingTextPage(): boolean {
    if (!this.book || !this.file) return false;
    const metric = this.book.spineMetrics[this.spineIndex];
    return Boolean(metric && metric.words >= 25);
  }

  private isObsidianDark(): boolean {
    return document.body.classList.contains("theme-dark");
  }

  private getObsidianColors() {
    const cs = getComputedStyle(document.body);
    return {
      bg: cs.getPropertyValue("--background-primary").trim(),
      fg: cs.getPropertyValue("--text-normal").trim(),
      muted: cs.getPropertyValue("--text-muted").trim(),
      link: cs.getPropertyValue("--text-accent").trim()
    };
  }

  private resolvePalette() {
    return resolveThemePalette(
      this.plugin.settings,
      this.isObsidianDark(),
      this.getObsidianColors()
    );
  }

  private applyChromeTheme(): void {
    const palette = this.resolvePalette();
    this.rootEl.style.setProperty("--ev-bg", palette.bg);
    this.rootEl.style.setProperty("--ev-fg", palette.fg);
    this.rootEl.style.setProperty("--ev-muted", palette.muted);
    this.rootEl.style.setProperty("--ev-border", palette.border);
    this.rootEl.toggleClass("ev-dark", palette.isDark);
    this.rootEl.toggleClass("ev-scrolled-mode", this.plugin.settings.layout === "scrolled");
    this.rootEl.toggleClass("ev-footer-enabled", this.plugin.settings.showFooter);
  }

  private loadChapter(
    index: number,
    opts?: { initialProgress?: number; initialFragment?: string | null; goToEnd?: boolean }
  ): void {
    if (!this.book || this.book.spine.length === 0) return;
    const clamped = Math.max(0, Math.min(this.book.spine.length - 1, index));
    this.spineIndex = clamped;
    this.chapterProgress = opts?.goToEnd ? 1 : opts?.initialProgress ?? 0;

    const chapter = this.book.renderChapter(clamped);
    const palette = this.resolvePalette();
    this.applyChromeTheme();

    const chapterLabel = this.book.getChapterLabel(clamped);
    this.subtitleEl.setText(chapterLabel !== this.book.metadata.title ? chapterLabel : "");
    this.highlightActiveToc();

    this.iframeEl.srcdoc = buildChapterSrcdoc(chapter, {
      settings: this.plugin.settings,
      palette,
      initialProgress: opts?.initialProgress ?? 0,
      initialFragment: opts?.initialFragment ?? null,
      goToEnd: Boolean(opts?.goToEnd),
      hasPrevChapter: clamped > 0,
      hasNextChapter: clamped < this.book.spine.length - 1
    });

    this.updateProgressUI();
    this.persistPosition();
  }

  private postToFrame(payload: Record<string, unknown>): void {
    this.iframeEl?.contentWindow?.postMessage(
      { target: "obsidian-epub-frame", ...payload },
      "*"
    );
  }

  public nextPage(): void {
    this.plugin.recordReadingActivity();
    if (this.plugin.settings.layout === "scrolled") {
      if (this.book && this.spineIndex < this.book.spine.length - 1) {
        this.loadChapter(this.spineIndex + 1);
      }
      return;
    }
    this.postToFrame({ type: "next-page" });
  }

  public prevPage(): void {
    this.plugin.recordReadingActivity();
    if (this.plugin.settings.layout === "scrolled") {
      if (this.spineIndex > 0) {
        this.loadChapter(this.spineIndex - 1);
      }
      return;
    }
    this.postToFrame({ type: "prev-page" });
  }

  public toggleHud(): void {
    this.plugin.recordReadingActivity();
    if (this.tocOpen || this.appearanceOpen) {
      this.setTocOpen(false);
      this.setAppearanceOpen(false);
      this.setHudVisible(false);
      return;
    }
    this.setHudVisible(!this.hudVisible);
  }

  private showHudTemporary(): void {
    this.setHudVisible(true);
  }

  private setHudVisible(visible: boolean): void {
    this.hudVisible = visible;
    this.rootEl.toggleClass("ev-hud-visible", visible);
  }

  private openAiAssistant(): void {
    if (!this.book || !this.file) return;
    const chapterText = this.iframeEl?.contentDocument?.body?.innerText?.trim() || "";
    const selectedText = this.iframeEl?.contentWindow?.getSelection()?.toString()?.trim() || "";
    const chapterLabel = this.book.getChapterLabel(this.spineIndex) || "";
    new PureEpubAiModal(this.app, this.plugin, {
      bookTitle: this.book.metadata.title || this.file.basename,
      author: this.book.metadata.creator || "",
      chapterLabel,
      chapterText,
      selectedText,
      epubFilePath: this.file.path,
    }).open();
  }

  public toggleToc(): void {
    this.setAppearanceOpen(false);
    this.setTocOpen(!this.tocOpen);
  }

  private setTocOpen(open: boolean): void {
    this.tocOpen = open;
    this.tocDrawerEl.toggleClass("is-open", open);
    this.tocBtnEl?.toggleClass("is-active", open);
    if (open) {
      this.setHudVisible(true);
      this.highlightActiveToc();
      if (this.tocCurrentRowEl) {
        this.tocCurrentRowEl.scrollIntoView({ block: "center", behavior: "auto" });
      }
    }
  }

  public toggleAppearance(): void {
    this.setTocOpen(false);
    this.setAppearanceOpen(!this.appearanceOpen);
  }

  private setAppearanceOpen(open: boolean): void {
    this.appearanceOpen = open;
    this.appearancePanelEl.toggleClass("is-open", open);
    this.aaBtnEl?.toggleClass("is-active", open);
    if (open) {
      this.setHudVisible(true);
      this.syncAppearanceControls();
    }
  }

  public resetToBookDefaults(): void {
    this.plugin.updateSettings({
      ...DEFAULT_SETTINGS,
      importFolder: this.plugin.settings.importFolder
    });
    this.pushStyleUpdate();
    this.syncAppearanceControls();
  }

  private pushStyleUpdate(): void {
    const palette = this.resolvePalette();
    this.applyChromeTheme();
    const overrideCss = buildOverrideCss(this.plugin.settings, palette);
    this.postToFrame({
      type: "update-style",
      settings: this.plugin.settings,
      overrideCss
    });
  }

  private onFrameMessage(e: MessageEvent): void {
    if (e.source !== this.iframeEl?.contentWindow) return;
    const msg = parseFrameMessage(e.data);
    if (!msg) return;

    this.plugin.recordReadingActivity();

    switch (msg.type) {
      case "metrics":
        this.currentPage = msg.currentPage;
        this.totalPages = msg.totalPages;
        this.chapterProgress = msg.progress;
        this.updateProgressUI();
        this.updateCurrentPositionBadge();
        this.persistPosition();
        break;
      case "chapter-next":
        if (this.book && this.spineIndex < this.book.spine.length - 1) {
          this.loadChapter(this.spineIndex + 1, { initialProgress: 0 });
        }
        break;
      case "chapter-prev":
        if (this.book && this.spineIndex > 0) {
          this.loadChapter(this.spineIndex - 1, { goToEnd: true });
        }
        break;
      case "toggle-hud":
        this.toggleHud();
        break;
      case "navigate-href": {
        if (!this.book) return;
        const targetIdx = this.book.findSpineIndex(msg.path);
        if (targetIdx >= 0) {
          if (targetIdx === this.spineIndex && msg.fragment) {
            this.postToFrame({ type: "jump-fragment", fragment: msg.fragment });
          } else {
            this.loadChapter(targetIdx, { initialFragment: msg.fragment });
          }
        }
        break;
      }
      case "open-external":
        window.open(msg.url, "_blank", "noopener");
        break;
      case "key":
        this.handleShortcutKey(msg.key);
        break;
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      this.nextPage();
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      this.prevPage();
    } else if (e.key === " ") {
      e.preventDefault();
      if (e.shiftKey) this.prevPage();
      else this.nextPage();
    } else {
      this.handleShortcutKey(e.key);
    }
  }

  private handleShortcutKey(key: string): void {
    if (key === "Escape") {
      this.setTocOpen(false);
      this.setAppearanceOpen(false);
      this.setHudVisible(false);
    } else if (key === "t") {
      this.toggleToc();
    } else if (key === "a") {
      this.toggleAppearance();
    }
  }

  private onScrub(bookFraction: number): void {
    if (!this.book || this.book.spine.length === 0) return;
    this.plugin.recordReadingActivity();
    const total = this.book.spine.length;
    const scaled = Math.max(0, Math.min(total - 0.0001, bookFraction * total));
    const targetSpine = Math.floor(scaled);
    const inChapter = scaled - targetSpine;

    if (targetSpine === this.spineIndex) {
      this.postToFrame({ type: "go-to-progress", progress: inChapter });
    } else {
      this.loadChapter(targetSpine, { initialProgress: inChapter });
    }
  }

  private updateProgressUI(): void {
    if (!this.book || this.book.spine.length === 0) return;
    const totalChapters = this.book.spine.length;
    const overall = this.book.getOverallProgress(this.spineIndex, this.chapterProgress);
    const pct = Math.round(Math.max(0, Math.min(1, overall)) * 100);

    if (this.plugin.settings.layout === "paginated") {
      this.pageInfoEl.setText(
        `Page ${this.currentPage + 1} of ${this.totalPages}  ·  Chapter ${this.spineIndex + 1}/${totalChapters}`
      );
    } else {
      this.pageInfoEl.setText(`Chapter ${this.spineIndex + 1} of ${totalChapters}`);
    }
    this.percentInfoEl.setText(`${pct}%`);
    this.scrubberEl.value = String(Math.round(((this.spineIndex + this.chapterProgress) / totalChapters) * 1000));
    this.updateRangeFill(this.scrubberEl);

    // Update minimal always-on reading footer
    const bookPage = this.book.getBookPage(this.spineIndex, this.chapterProgress);
    const remaining = this.book.getChapterRemaining(
      this.spineIndex,
      this.chapterProgress,
      this.currentPage,
      this.totalPages,
      this.plugin.settings.layout
    );

    if (remaining.pagesLeft <= 0) {
      this.footerLeftEl.setText("End of chapter");
    } else {
      const pageWord = remaining.pagesLeft === 1 ? "page" : "pages";
      if (remaining.minutesLeft > 0) {
        this.footerLeftEl.setText(`${remaining.minutesLeft}m and ${remaining.pagesLeft} ${pageWord} left in chapter`);
      } else {
        this.footerLeftEl.setText(`${remaining.pagesLeft} ${pageWord} left in chapter`);
      }
    }
    this.footerRightEl.setText(`${bookPage} / ${this.book.totalBookPages}`);
  }

  private persistPosition(): void {
    if (!this.file || !this.book) return;
    this.plugin.saveBookPosition(this.file.path, this.spineIndex, this.chapterProgress, {
      overallProgress: this.book.getOverallProgress(this.spineIndex, this.chapterProgress),
      title: this.book.metadata.title || this.file.basename,
      author: this.book.metadata.creator || "",
      coverThumb: this.coverThumb ?? undefined
    });
  }

  private generateCoverThumb(dataUri: string): Promise<string | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxW = 96;
        const maxH = 144;
        const scale = Math.min(maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight), 1);
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = createEl("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL("image/jpeg", 0.78));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUri;
    });
  }

  private renderToc(): void {
    this.tocListEl.empty();
    this.tocCurrentRowEl = null;
    if (!this.book) return;

    const hasNativeNesting = this.book.toc.some((item) => item.children.length > 0);
    const isPartHeading = (label: string) =>
      /^(part|book|act|volume|section)\b/i.test(label.trim());
    const isChapterEntry = (label: string) =>
      /^(chapter|ch\.?|prologue|epilogue|interlude)\b/i.test(label.trim());

    let inPartSection = false;

    const appendItems = (items: TocItem[], depth: number) => {
      for (const item of items) {
        let effectiveDepth = depth;
        let isPart = false;

        if (hasNativeNesting) {
          isPart = item.children.length > 0 || isPartHeading(item.label);
        } else if (isPartHeading(item.label)) {
          inPartSection = true;
          isPart = true;
          effectiveDepth = 0;
        } else if (inPartSection && isChapterEntry(item.label)) {
          effectiveDepth = 1;
        } else if (inPartSection) {
          if (/^(acknowledg|about|appendix|glossary|author|also by|bonus|afterword|notes)/i.test(item.label.trim())) {
            inPartSection = false;
            effectiveDepth = 0;
          } else {
            effectiveDepth = 1;
          }
        }

        const row = this.tocListEl.createEl("button", {
          cls: isPart ? "ev-toc-item ev-toc-part" : "ev-toc-item",
          attr: { type: "button", "data-spine": String(item.spineIndex) }
        });
        row.style.setProperty("--ev-toc-depth", String(effectiveDepth));
        row.createSpan({ cls: "ev-toc-label", text: item.label });
        if (this.book && item.spineIndex >= 0) {
          row.createSpan({
            cls: "ev-toc-page",
            text: String(this.book.getStartPage(item.spineIndex))
          });
        }

        row.addEventListener("click", () => {
          if (item.spineIndex >= 0) {
            this.loadChapter(item.spineIndex, { initialFragment: item.fragment });
            this.setTocOpen(false);
            this.setHudVisible(false);
          }
        });
        if (item.children.length > 0) {
          appendItems(item.children, depth + 1);
        }
      }
    };

    appendItems(this.book.toc, 0);
    this.highlightActiveToc();
  }

  private highlightActiveToc(): void {
    const buttons = Array.from(this.tocListEl.querySelectorAll<HTMLButtonElement>(".ev-toc-item"));
    let activeBtn: HTMLButtonElement | null = null;
    for (const btn of buttons) {
      btn.removeClass("is-active");
      const idx = Number(btn.getAttribute("data-spine"));
      if (idx >= 0 && idx <= this.spineIndex) {
        activeBtn = btn;
      }
    }
    if (activeBtn) activeBtn.addClass("is-active");

    if (this.tocCurrentRowEl) {
      this.tocCurrentRowEl.remove();
      this.tocCurrentRowEl = null;
    }

    if (!this.book) return;
    const bookPage = this.book.getBookPage(this.spineIndex, this.chapterProgress);
    const currentRow = this.tocListEl.createEl("button", {
      cls: "ev-toc-current",
      attr: { type: "button" }
    });
    const leftGroup = currentRow.createSpan({ cls: "ev-toc-current-left" });
    const iconEl = leftGroup.createSpan({ cls: "ev-toc-current-icon" });
    setIcon(iconEl, "book-open");
    leftGroup.createSpan({ text: "Current Position" });
    currentRow.createSpan({ cls: "ev-toc-page ev-toc-current-page", text: String(bookPage) });
    currentRow.addEventListener("click", () => {
      this.setTocOpen(false);
      this.setHudVisible(false);
    });

    if (activeBtn && activeBtn.nextSibling) {
      this.tocListEl.insertBefore(currentRow, activeBtn.nextSibling);
    } else if (activeBtn) {
      this.tocListEl.appendChild(currentRow);
    } else if (this.tocListEl.firstChild) {
      this.tocListEl.insertBefore(currentRow, this.tocListEl.firstChild);
    }
    this.tocCurrentRowEl = currentRow;
  }

  private updateCurrentPositionBadge(): void {
    if (!this.book || !this.tocCurrentRowEl) return;
    const pageEl = this.tocCurrentRowEl.querySelector<HTMLElement>(".ev-toc-current-page");
    if (pageEl) {
      pageEl.setText(String(this.book.getBookPage(this.spineIndex, this.chapterProgress)));
    }
  }

  private buildAppearancePanel(): void {
    this.appearancePanelEl.empty();
    const s = this.plugin.settings;

    // 1. Themes
    const themeSec = this.appearancePanelEl.createDiv({ cls: "ev-panel-section" });
    themeSec.createDiv({ cls: "ev-panel-label", text: "Theme" });
    const swatchRow = themeSec.createDiv({ cls: "ev-theme-row" });
    const themes: { id: ReaderTheme; label: string }[] = [
      { id: "auto", label: "Auto" },
      { id: "light", label: "Paper" },
      { id: "sepia", label: "Sepia" },
      { id: "dark", label: "Dark" },
      { id: "custom", label: "Custom" }
    ];
    for (const t of themes) {
      const btn = swatchRow.createEl("button", {
        cls: `ev-theme-swatch ev-swatch-${t.id}`,
        text: t.label,
        attr: { type: "button", "data-theme": t.id }
      });
      btn.addEventListener("click", () => {
        this.plugin.updateSettings({ theme: t.id });
        this.pushStyleUpdate();
        this.syncAppearanceControls();
      });
    }

    const customRow = themeSec.createDiv({ cls: "ev-custom-colors", attr: { "data-custom-row": "true" } });
    const bgWrap = customRow.createEl("label", { cls: "ev-color-field" });
    bgWrap.createSpan({ cls: "ev-color-label", text: "Background" });
    const bgInput = bgWrap.createEl("input", {
      cls: "ev-color-input",
      attr: { type: "color", "data-control": "customBg" }
    });
    bgInput.value = s.customBg;
    bgInput.addEventListener("input", () => {
      this.plugin.updateSettings({ theme: "custom", customBg: bgInput.value });
      this.pushStyleUpdate();
      this.syncAppearanceControls();
    });

    const fgWrap = customRow.createEl("label", { cls: "ev-color-field" });
    fgWrap.createSpan({ cls: "ev-color-label", text: "Text" });
    const fgInput = fgWrap.createEl("input", {
      cls: "ev-color-input",
      attr: { type: "color", "data-control": "customFg" }
    });
    fgInput.value = s.customFg;
    fgInput.addEventListener("input", () => {
      this.plugin.updateSettings({ theme: "custom", customFg: fgInput.value });
      this.pushStyleUpdate();
      this.syncAppearanceControls();
    });

    // 2. Layout & Columns
    const layoutSec = this.appearancePanelEl.createDiv({ cls: "ev-panel-section ev-panel-divider" });
    layoutSec.createDiv({ cls: "ev-panel-label", text: "Reading Mode" });
    const layoutRow = layoutSec.createDiv({ cls: "ev-segmented" });
    const layouts: { id: ReaderLayout; label: string }[] = [
      { id: "paginated", label: "Paginated" },
      { id: "scrolled", label: "Scrolled" }
    ];
    for (const l of layouts) {
      const btn = layoutRow.createEl("button", {
        cls: "ev-seg-btn",
        text: l.label,
        attr: { type: "button", "data-layout": l.id }
      });
      btn.addEventListener("click", () => {
        this.plugin.updateSettings({ layout: l.id });
        this.pushStyleUpdate();
        this.syncAppearanceControls();
      });
    }

    const colRow = layoutSec.createDiv({ cls: "ev-segmented ev-mt-sm" });
    const cols: { id: ColumnMode; label: string }[] = [
      { id: "auto", label: "Auto Spread" },
      { id: "1", label: "1 Page" },
      { id: "2", label: "2 Pages" }
    ];
    for (const c of cols) {
      const btn = colRow.createEl("button", {
        cls: "ev-seg-btn",
        text: c.label,
        attr: { type: "button", "data-cols": c.id }
      });
      btn.addEventListener("click", () => {
        this.plugin.updateSettings({ columns: c.id });
        this.pushStyleUpdate();
        this.syncAppearanceControls();
      });
    }

    // 3. Font Family
    const fontSec = this.appearancePanelEl.createDiv({ cls: "ev-panel-section ev-panel-divider" });
    fontSec.createDiv({ cls: "ev-panel-label", text: "Font" });
    const fontWrap = fontSec.createDiv({ cls: "ev-select-wrap" });
    const fontSelect = fontWrap.createEl("select", { cls: "ev-select", attr: { "data-control": "fontFamily" } });
    for (const [key, info] of Object.entries(FONT_PRESET_STACKS) as [FontPreset, { label: string }][]) {
      fontSelect.createEl("option", { value: key, text: info.label });
    }
    fontSelect.value = s.fontFamily;
    fontSelect.addEventListener("change", () => {
      this.plugin.updateSettings({ fontFamily: fontSelect.value as FontPreset });
      this.pushStyleUpdate();
    });
    const fontChevron = fontWrap.createSpan({ cls: "ev-select-chevron", attr: { "aria-hidden": "true" } });
    setIcon(fontChevron, "chevron-down");

    // 4. Font Size
    this.createSliderControl(
      this.appearancePanelEl,
      "Font Size",
      "fontSize",
      75,
      180,
      5,
      (v) => (v === 100 ? "Book Default" : `${v}%`),
      (v) => {
        this.plugin.updateSettings({ fontSize: v });
        this.pushStyleUpdate();
      }
    );

    // 5. Line Height
    this.createSliderControl(
      this.appearancePanelEl,
      "Line Height",
      "lineHeight",
      115,
      220,
      5,
      (v) => (v <= 115 ? "Book Default" : (v / 100).toFixed(2)),
      (v) => {
        this.plugin.updateSettings({ lineHeight: v <= 115 ? 0 : v / 100 });
        this.pushStyleUpdate();
      }
    );

    // 6. Paragraph Spacing
    this.createSliderControl(
      this.appearancePanelEl,
      "Paragraph Spacing",
      "paragraphSpacing",
      -10,
      160,
      10,
      (v) => (v < 0 ? "Book Default" : `${(v / 100).toFixed(1)} em`),
      (v) => {
        this.plugin.updateSettings({ paragraphSpacing: v < 0 ? -1 : v / 100 });
        this.pushStyleUpdate();
      }
    );

    // 7. Page Margins
    this.createSliderControl(
      this.appearancePanelEl,
      "Page Margins",
      "marginX",
      24,
      140,
      8,
      (v) => `${v}px`,
      (v) => {
        this.plugin.updateSettings({ marginX: v, marginY: Math.max(28, Math.round(v * 0.78)) });
        this.pushStyleUpdate();
      }
    );

    // 8. Reading Footer Toggle
    const footerSec = this.appearancePanelEl.createDiv({ cls: "ev-panel-section ev-panel-divider" });
    const toggleRow = footerSec.createEl("label", { cls: "ev-toggle-row" });
    toggleRow.createSpan({ cls: "ev-panel-label", text: "Reading Footer" });
    const switchWrap = toggleRow.createSpan({ cls: "ev-switch" });
    const footerCheck = switchWrap.createEl("input", {
      cls: "ev-switch-input",
      attr: { type: "checkbox", "data-control": "showFooter" }
    });
    switchWrap.createSpan({ cls: "ev-switch-track" });
    footerCheck.checked = s.showFooter;
    footerCheck.addEventListener("change", () => {
      this.plugin.updateSettings({ showFooter: footerCheck.checked });
      this.applyChromeTheme();
    });

    // 9. Reset to Book Defaults
    const footer = this.appearancePanelEl.createDiv({ cls: "ev-panel-footer" });
    const resetBtn = footer.createEl("button", {
      cls: "ev-reset-btn",
      text: "Reset to Book Defaults",
      attr: { type: "button" }
    });
    resetBtn.addEventListener("click", () => this.resetToBookDefaults());

    this.syncAppearanceControls();
  }

  private createSliderControl(
    parent: HTMLElement,
    label: string,
    controlKey: string,
    min: number,
    max: number,
    step: number,
    formatValue: (val: number) => string,
    onChange: (val: number) => void
  ): void {
    const sec = parent.createDiv({ cls: "ev-panel-section" });
    const header = sec.createDiv({ cls: "ev-slider-header" });
    header.createSpan({ cls: "ev-panel-label", text: label });
    const valSpan = header.createSpan({
      cls: "ev-slider-value",
      attr: { "data-value-for": controlKey }
    });
    const input = sec.createEl("input", {
      cls: "ev-slider",
      attr: {
        type: "range",
        min: String(min),
        max: String(max),
        step: String(step),
        "data-control": controlKey
      }
    });
    input.addEventListener("input", () => {
      const num = Number(input.value);
      this.updateRangeFill(input);
      valSpan.setText(formatValue(num));
      onChange(num);
    });
  }

  private updateRangeFill(input: HTMLInputElement): void {
    const min = Number(input.min || "0");
    const max = Number(input.max || "100");
    const val = Number(input.value || "0");
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    input.setCssProps({ "--ev-fill": `${pct.toFixed(1)}%` });
  }

  private syncAppearanceControls(): void {
    const s = this.plugin.settings;
    this.appearancePanelEl.querySelectorAll<HTMLElement>("[data-theme]").forEach((el) => {
      el.toggleClass("is-active", el.getAttribute("data-theme") === s.theme);
    });
    const customSwatch = this.appearancePanelEl.querySelector<HTMLElement>(".ev-swatch-custom");
    if (customSwatch) {
      customSwatch.style.setProperty("--ev-custom-bg", s.customBg);
      customSwatch.style.setProperty("--ev-custom-fg", s.customFg);
    }
    const customRow = this.appearancePanelEl.querySelector<HTMLElement>("[data-custom-row]");
    if (customRow) {
      customRow.toggleClass("is-visible", s.theme === "custom");
    }
    const bgInput = this.appearancePanelEl.querySelector<HTMLInputElement>('[data-control="customBg"]');
    if (bgInput) bgInput.value = s.customBg;
    const fgInput = this.appearancePanelEl.querySelector<HTMLInputElement>('[data-control="customFg"]');
    if (fgInput) fgInput.value = s.customFg;
    this.appearancePanelEl.querySelectorAll<HTMLElement>("[data-layout]").forEach((el) => {
      el.toggleClass("is-active", el.getAttribute("data-layout") === s.layout);
    });
    this.appearancePanelEl.querySelectorAll<HTMLElement>("[data-cols]").forEach((el) => {
      el.toggleClass("is-active", el.getAttribute("data-cols") === s.columns);
    });

    const fontSelect = this.appearancePanelEl.querySelector<HTMLSelectElement>('[data-control="fontFamily"]');
    if (fontSelect) fontSelect.value = s.fontFamily;

    const footerCheck = this.appearancePanelEl.querySelector<HTMLInputElement>('[data-control="showFooter"]');
    if (footerCheck) footerCheck.checked = s.showFooter;

    const setSlider = (key: string, num: number, label: string) => {
      const input = this.appearancePanelEl.querySelector<HTMLInputElement>(`[data-control="${key}"]`);
      const val = this.appearancePanelEl.querySelector<HTMLElement>(`[data-value-for="${key}"]`);
      if (input) {
        input.value = String(num);
        this.updateRangeFill(input);
      }
      if (val) val.setText(label);
    };

    setSlider("fontSize", s.fontSize, s.fontSize === 100 ? "Book Default" : `${s.fontSize}%`);
    const lhVal = s.lineHeight <= 0 ? 115 : Math.round(s.lineHeight * 100);
    setSlider("lineHeight", lhVal, s.lineHeight <= 0 ? "Book Default" : s.lineHeight.toFixed(2));
    const psVal = s.paragraphSpacing < 0 ? -10 : Math.round(s.paragraphSpacing * 100);
    setSlider("paragraphSpacing", psVal, s.paragraphSpacing < 0 ? "Book Default" : `${s.paragraphSpacing.toFixed(1)} em`);
    setSlider("marginX", s.marginX, `${s.marginX}px`);
  }
}
