import { Plugin } from "obsidian";
import { DEFAULT_SETTINGS, PluginData, ReaderSettings } from "./types";
import { EPUB_VIEW_TYPE, EPUBViewerView } from "./view";

export default class EPUBViewerPlugin extends Plugin {
  public settings: ReaderSettings = { ...DEFAULT_SETTINGS };
  private positions: PluginData["positions"] = {};
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    await this.loadPluginData();

    this.registerView(EPUB_VIEW_TYPE, (leaf) => new EPUBViewerView(leaf, this));
    this.registerExtensions(["epub"], EPUB_VIEW_TYPE);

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
      id: "reset-book-defaults",
      name: "Reset Typography to Book Defaults",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(EPUBViewerView);
        if (!view) return false;
        if (!checking) view.resetToBookDefaults();
        return true;
      }
    });
  }

  onunload(): void {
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
  }

  public updateSettings(partial: Partial<ReaderSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.scheduleSave();
  }

  public getBookPosition(filePath: string) {
    return this.positions[filePath] || null;
  }

  public saveBookPosition(filePath: string, spineIndex: number, progress: number): void {
    this.positions[filePath] = {
      spineIndex,
      progress,
      updatedAt: Date.now()
    };
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      const data: PluginData = {
        settings: this.settings,
        positions: this.positions
      };
      void this.saveData(data);
    }, 350);
  }
}
