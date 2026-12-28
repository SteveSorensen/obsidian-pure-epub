import { App, Plugin, PluginSettingTab, Setting, SettingDefinitionItem, TFile, normalizePath } from "obsidian";
import { EPUB_HOME_VIEW_TYPE, PureEpubHomeView } from "./home-view";
import {
  DEFAULT_PURE_AI_MODELS,
  PureAiModelOption,
  PureAiProvider,
} from "./aiKit/pureAiTypes";
import {
  isDesktopAiAvailable,
  listPureAiModels,
  testPureAiConnection,
} from "./aiKit/pureAiCore";
import {
  BookPosition,
  DEFAULT_GOALS,
  DEFAULT_SETTINGS,
  PluginData,
  ReaderSettings,
  ReadingGoalsData
} from "./types";
import { EPUB_VIEW_TYPE, EPUBViewerView, setNativeStatusBarHidden } from "./view";

const TRACK_INTERVAL_MS = 15000;
const IDLE_TIMEOUT_MS = 120000;

function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface WeekDayStatus {
  label: string;
  dateKey: string;
  seconds: number;
  completed: boolean;
  isToday: boolean;
  isPast: boolean;
}

export default class EPUBViewerPlugin extends Plugin {
  public settings: ReaderSettings = { ...DEFAULT_SETTINGS };
  public goals: ReadingGoalsData = { ...DEFAULT_GOALS, dailySeconds: {} };
  private positions: PluginData["positions"] = {};
  private saveTimer: number | null = null;
  private lastActivityAt = 0;

  async onload(): Promise<void> {
    await this.loadPluginData();

    this.registerView(EPUB_VIEW_TYPE, (leaf) => new EPUBViewerView(leaf, this));
    this.registerView(EPUB_HOME_VIEW_TYPE, (leaf) => new PureEpubHomeView(leaf, this));
    this.registerExtensions(["epub"], EPUB_VIEW_TYPE);

    this.addRibbonIcon("book-open", "Pure EPUB — Reading Goals & Library", () => {
      void this.openHomeView();
    });

    this.addSettingTab(new PureEpubSettingTab(this.app, this));

    this.addCommand({
      id: "open-home",
      name: "Open Reading Goals & Library",
      callback: () => {
        void this.openHomeView();
      }
    });

    this.addCommand({
      id: "import-epub",
      name: "Import EPUB from file system",
      callback: () => {
        void this.importEpubFiles();
      }
    });

    this.addCommand({
      id: "toggle-toc",
      name: "Toggle Table of Contents",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(EPUBViewerView);
        if (!view) return false;
        if (!checking) view.toggleToc();
        return true;
      }
    });

    this.addCommand({
      id: "toggle-appearance",
      name: "Toggle Appearance & Typography",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(EPUBViewerView);
        if (!view) return false;
        if (!checking) view.toggleAppearance();
        return true;
      }
    });

    this.addCommand({
      id: "toggle-focus-mode",
      name: "Toggle Immersive Focus Mode",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(EPUBViewerView);
        if (!view) return false;
        if (!checking) view.toggleImmersiveMode();
        return true;
      }
    });

    this.addCommand({
      id: "reset-book-defaults",
      name: "Reset Typography to Book Defaults",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(EPUBViewerView);
        if (!view) return false;
        if (!checking) view.resetToBookDefaults();
        return true;
      }
    });

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (!leaf || !(leaf.view instanceof EPUBViewerView)) {
          if (document.body.hasClass("ev-immersive-mode")) {
            document.body.removeClass("ev-immersive-mode");
            setNativeStatusBarHidden(false);
          }
        }
      })
    );

    // Track active reading time every 15 seconds while a Pure EPUB view is active and non-idle
    this.registerInterval(
      window.setInterval(() => {
        this.tickReadingTimer();
      }, TRACK_INTERVAL_MS)
    );
  }

  onunload(): void {
    if (document.body.hasClass("ev-immersive-mode")) {
      document.body.removeClass("ev-immersive-mode");
      setNativeStatusBarHidden(false);
    }
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
  }

  private async loadPluginData(): Promise<void> {
    const raw = (await this.loadData()) as Partial<PluginData> | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(raw?.settings || {})
    };
    this.positions = raw?.positions || {};
    this.goals = {
      dailyGoalMinutes: raw?.goals?.dailyGoalMinutes ?? DEFAULT_GOALS.dailyGoalMinutes,
      dailySeconds: { ...(raw?.goals?.dailySeconds || {}) },
      bestStreak: raw?.goals?.bestStreak ?? 0
    };
    this.recomputeBestStreak();
  }

  public updateSettings(partial: Partial<ReaderSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.scheduleSave();
    this.refreshReaderViews();
  }

  public getBookPosition(filePath: string): BookPosition | null {
    return this.positions[filePath] || null;
  }

  public saveBookPosition(
    filePath: string,
    spineIndex: number,
    progress: number,
    meta?: { overallProgress?: number; title?: string; author?: string; coverThumb?: string }
  ): void {
    const prev = this.positions[filePath];
    this.positions[filePath] = {
      spineIndex,
      progress,
      overallProgress: meta?.overallProgress ?? prev?.overallProgress,
      title: meta?.title ?? prev?.title,
      author: meta?.author ?? prev?.author,
      coverThumb: meta?.coverThumb ?? prev?.coverThumb,
      updatedAt: Date.now()
    };
    this.scheduleSave();
  }

  public removeBookPosition(filePath: string): void {
    if (this.positions[filePath]) {
      delete this.positions[filePath];
      this.scheduleSave();
      this.refreshHomeViews();
    }
  }

  public clearAllBookPositions(): void {
    this.positions = {};
    this.scheduleSave();
    this.refreshHomeViews();
  }

  public recordReadingActivity(): void {
    this.lastActivityAt = Date.now();
  }

  private tickReadingTimer(): void {
    if (document.visibilityState !== "visible") return;
    const activeView = this.app.workspace.getActiveViewOfType(EPUBViewerView);
    if (!activeView || !activeView.isReadingTextPage()) return;
    if (Date.now() - this.lastActivityAt > IDLE_TIMEOUT_MS) return;

    const todayKey = formatLocalDateKey(new Date());
    const prev = this.goals.dailySeconds[todayKey] || 0;
    this.goals.dailySeconds[todayKey] = prev + Math.round(TRACK_INTERVAL_MS / 1000);
    this.recomputeBestStreak();
    this.scheduleSave();
    this.refreshHomeViews();
  }

  public getTodayReadingSeconds(): number {
    const todayKey = formatLocalDateKey(new Date());
    return this.goals.dailySeconds[todayKey] || 0;
  }

  public setDailyGoalMinutes(minutes: number): void {
    const clamped = Math.max(1, Math.min(600, Math.round(minutes)));
    this.goals.dailyGoalMinutes = clamped;
    this.recomputeBestStreak();
    this.scheduleSave();
    this.refreshHomeViews();
  }

  public getCurrentWeekStatus(): WeekDayStatus[] {
    const labels = ["S", "M", "T", "W", "T", "F", "S"];
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = formatLocalDateKey(todayStart);
    const sunday = new Date(todayStart);
    sunday.setDate(todayStart.getDate() - todayStart.getDay());

    const thresholdSec = Math.max(60, this.goals.dailyGoalMinutes * 60);
    const result: WeekDayStatus[] = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      const key = formatLocalDateKey(d);
      const secs = this.goals.dailySeconds[key] || 0;
      result.push({
        label: labels[i],
        dateKey: key,
        seconds: secs,
        completed: secs >= thresholdSec,
        isToday: key === todayKey,
        isPast: d.getTime() < todayStart.getTime()
      });
    }
    return result;
  }

  public getCurrentStreak(): number {
    const thresholdSec = Math.max(60, this.goals.dailyGoalMinutes * 60);
    const now = new Date();
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = formatLocalDateKey(cursor);

    if ((this.goals.dailySeconds[todayKey] || 0) < thresholdSec) {
      cursor.setDate(cursor.getDate() - 1);
    }

    let streak = 0;
    while (true) {
      const key = formatLocalDateKey(cursor);
      if ((this.goals.dailySeconds[key] || 0) >= thresholdSec) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  private recomputeBestStreak(): void {
    const current = this.getCurrentStreak();
    if (current > this.goals.bestStreak) {
      this.goals.bestStreak = current;
    }
  }

  public getRecentBooks(): { file: TFile; position: BookPosition }[] {
    const entries: { file: TFile; position: BookPosition }[] = [];
    for (const [path, pos] of Object.entries(this.positions)) {
      const abstractFile = this.app.vault.getAbstractFileByPath(path);
      if (abstractFile instanceof TFile && abstractFile.extension.toLowerCase() === "epub") {
        entries.push({ file: abstractFile, position: pos });
      }
    }
    entries.sort((a, b) => b.position.updatedAt - a.position.updatedAt);
    return entries;
  }

  public async openHomeView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(EPUB_HOME_VIEW_TYPE);
    if (existing.length > 0) {
      const leaf = existing[0];
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      const view = leaf.view;
      if (view instanceof PureEpubHomeView) view.render();
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: EPUB_HOME_VIEW_TYPE, active: true });
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
  }

  public async importEpubFiles(): Promise<void> {
    const input = document.body.createEl("input", {
      cls: "ev-hidden-file-input",
      attr: {
        type: "file",
        accept: ".epub,application/epub+zip",
        multiple: "true"
      }
    });

    const cleanup = () => {
      input.remove();
    };

    input.addEventListener("cancel", cleanup);
    input.addEventListener("change", () => {
      const files = input.files ? Array.from(input.files) : [];
      cleanup();
      if (files.length === 0) return;
      void this.processImportedFiles(files);
    });

    input.click();
  }

  private async processImportedFiles(files: File[]): Promise<void> {
    const folder = this.settings.importFolder.trim().replace(/^\/+|\/+$/g, "");
    if (folder) {
      const normalizedFolder = normalizePath(folder);
      if (!this.app.vault.getAbstractFileByPath(normalizedFolder)) {
        await this.app.vault.createFolder(normalizedFolder);
      }
    }

    const created: TFile[] = [];
    for (const file of files) {
      const safeName = file.name.endsWith(".epub") ? file.name : `${file.name}.epub`;
      const targetPath = this.resolveUniqueVaultPath(folder, safeName);
      const buffer = await file.arrayBuffer();
      const createdFile = await this.app.vault.createBinary(targetPath, buffer);
      created.push(createdFile);
    }

    if (created.length >= 1) {
      const leaf = this.app.workspace.getLeaf(false);
      await leaf.openFile(created[0]);
    }
    this.refreshHomeViews();
  }

  private resolveUniqueVaultPath(folder: string, fileName: string): string {
    const base = fileName.replace(/\.epub$/i, "");
    const makePath = (name: string) => normalizePath(folder ? `${folder}/${name}` : name);

    let candidate = makePath(`${base}.epub`);
    let counter = 1;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      candidate = makePath(`${base} (${counter}).epub`);
      counter++;
    }
    return candidate;
  }

  private refreshHomeViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(EPUB_HOME_VIEW_TYPE)) {
      if (leaf.view instanceof PureEpubHomeView) {
        leaf.view.render();
      }
    }
  }

  private refreshReaderViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(EPUB_VIEW_TYPE)) {
      if (leaf.view instanceof EPUBViewerView) {
        leaf.view.onExternalSettingsChanged();
      }
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      const data: PluginData = {
        settings: this.settings,
        positions: this.positions,
        goals: this.goals
      };
      void this.saveData(data);
    }, 350);
  }
}

class PureEpubSettingTab extends PluginSettingTab {
  private plugin: EPUBViewerPlugin;

  constructor(app: App, plugin: EPUBViewerPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: "Daily reading goal (minutes)",
        desc: "Target reading time per day for your streak and Reading Goals ring.",
        control: {
          type: "number",
          key: "dailyGoalMinutes",
          defaultValue: DEFAULT_GOALS.dailyGoalMinutes,
          placeholder: "30",
          min: 1,
          max: 600,
          step: 1
        }
      },
      {
        name: "Default import folder",
        desc: "Vault folder where imported EPUB files are copied (leave blank for vault root).",
        control: {
          type: "text",
          key: "importFolder",
          defaultValue: DEFAULT_SETTINGS.importFolder,
          placeholder: "Books"
        }
      },
      {
        name: "Show reading footer",
        desc: "Display remaining chapter time/pages and book page count along the bottom edge while reading.",
        control: {
          type: "toggle",
          key: "showFooter",
          defaultValue: DEFAULT_SETTINGS.showFooter
        }
      }
    ];
  }

  override getControlValue(key: string): unknown {
    switch (key) {
      case "dailyGoalMinutes":
        return this.plugin.goals.dailyGoalMinutes;
      case "importFolder":
        return this.plugin.settings.importFolder;
      case "showFooter":
        return this.plugin.settings.showFooter;
      default:
        return undefined;
    }
  }

  override setControlValue(key: string, value: unknown): void {
    switch (key) {
      case "dailyGoalMinutes": {
        const parsed = typeof value === "number" ? value : Number(value);
        if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 600) {
          this.plugin.setDailyGoalMinutes(parsed);
        }
        break;
      }
      case "importFolder": {
        if (typeof value === "string") {
          this.plugin.updateSettings({ importFolder: value.trim() });
        }
        break;
      }
      case "showFooter": {
        if (typeof value === "boolean") {
          this.plugin.updateSettings({ showFooter: value });
        }
        break;
      }
    }
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Daily reading goal (minutes)")
      .setDesc("Target reading time per day for your streak and Reading Goals ring.")
      .addText((text) =>
        text
          .setPlaceholder("30")
          .setValue(String(this.plugin.goals.dailyGoalMinutes))
          .onChange((value) => {
            const parsed = Number(value);
            if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 600) {
              this.plugin.setDailyGoalMinutes(parsed);
            }
          })
      );

    new Setting(containerEl)
      .setName("Default import folder")
      .setDesc("Vault folder where imported EPUB files are copied (leave blank for vault root).")
      .addText((text) =>
        text
          .setPlaceholder("Books")
          .setValue(this.plugin.settings.importFolder)
          .onChange((value) => {
            this.plugin.updateSettings({ importFolder: value.trim() });
          })
      );

    new Setting(containerEl)
      .setName("Show reading footer")
      .setDesc("Display remaining chapter time/pages and book page count along the bottom edge while reading.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showFooter)
          .onChange((value) => {
            this.plugin.updateSettings({ showFooter: value });
          })
      );

    if (isDesktopAiAvailable()) {
      new Setting(containerEl).setName("AI Power Features (Desktop Only)").setHeading();

      const currentProvider: PureAiProvider = this.plugin.settings.aiProvider || "gemini";
      let modelSelectEl: HTMLSelectElement | null = null;
      let modelSetting: Setting | null = null;

      const populateModels = (models: PureAiModelOption[], loading = false, errMsg = "") => {
        if (!modelSelectEl || !modelSetting) return;
        modelSelectEl.empty();
        const saved = (this.plugin.settings.aiModel || "").trim() || DEFAULT_PURE_AI_MODELS[currentProvider];
        if (loading) {
          modelSelectEl.createEl("option", { value: saved, text: "Loading available models..." });
          modelSetting.setDesc("Fetching live model list from your provider...");
          return;
        }
        if (errMsg) {
          modelSelectEl.createEl("option", { value: saved, text: `${saved} (default)` });
          modelSetting.setDesc(`Could not load models: ${errMsg}`);
          return;
        }
        if (models.length === 0) {
          modelSelectEl.createEl("option", { value: saved, text: `${saved} (default)` });
          modelSetting.setDesc("Enter your API key above to load available models.");
          return;
        }
        const ids = new Set(models.map((m) => m.id));
        if (!ids.has(saved)) {
          modelSelectEl.createEl("option", { value: saved, text: `${saved} (current)` });
        }
        for (const m of models) {
          modelSelectEl.createEl("option", { value: m.id, text: m.label });
        }
        modelSelectEl.value = saved;
        modelSetting.setDesc(`${models.length} models available for ${currentProvider}.`);
      };

      const fetchModels = async (force = false) => {
        const key = (this.plugin.settings.aiApiKey || "").trim();
        if (!key) {
          populateModels([]);
          return;
        }
        populateModels([], true);
        try {
          const list = await listPureAiModels(currentProvider, key, force);
          populateModels(list);
        } catch (err) {
          populateModels([], false, err instanceof Error ? err.message : String(err));
        }
      };

      new Setting(containerEl)
        .setName("AI Provider")
        .setDesc("Choose which AI provider powers Pure EPUB chapter summaries, Q&A, and Mind Map outlines.")
        .addDropdown((dd) => {
          dd.addOption("gemini", "Google Gemini");
          dd.addOption("openai", "OpenAI");
          dd.addOption("anthropic", "Anthropic Claude");
          dd.setValue(currentProvider);
          dd.onChange((val) => {
            const next = val as PureAiProvider;
            this.plugin.updateSettings({
              aiProvider: next,
              aiModel: DEFAULT_PURE_AI_MODELS[next],
            });
            this.display();
          });
        });

      new Setting(containerEl)
        .setName("API Key")
        .setDesc("Stored locally in this plugin's settings. Paste a key to unlock the AI button while reading.")
        .addText((text) => {
          text.inputEl.type = "password";
          text
            .setPlaceholder("Paste API key...")
            .setValue(this.plugin.settings.aiApiKey || "")
            .onChange((value) => {
              this.plugin.updateSettings({ aiApiKey: value.trim() });
            });
        });

      modelSetting = new Setting(containerEl)
        .setName("Model")
        .setDesc("Available models load automatically after entering your API key.")
        .addDropdown((dd) => {
          modelSelectEl = dd.selectEl;
          dd.onChange((value) => {
            if (value) this.plugin.updateSettings({ aiModel: value });
          });
        })
        .addExtraButton((btn) =>
          btn
            .setIcon("refresh-cw")
            .setTooltip("Refresh available models")
            .onClick(() => {
              void fetchModels(true);
            })
        );

      void fetchModels(false);

      const testSetting = new Setting(containerEl)
        .setName("Test connection")
        .setDesc("Verify your provider, model, and API key.");
      const statusEl = testSetting.descEl.createDiv();
      testSetting.addButton((btn) =>
        btn
          .setButtonText("Test API Key")
          .setCta()
          .onClick(() => {
            void (async () => {
              btn.setDisabled(true);
              btn.setButtonText("Testing...");
              const res = await testPureAiConnection(this.plugin.settings);
              statusEl.setText(res.message);
              btn.setDisabled(false);
              btn.setButtonText("Test API Key");
            })();
          })
      );
    }
  }
}
