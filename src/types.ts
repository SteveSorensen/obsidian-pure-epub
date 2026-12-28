import { DEFAULT_PURE_AI_MODELS, PureAiProvider, PureAiSkill } from "./aiKit/pureAiTypes";

export type ReaderTheme = "auto" | "light" | "sepia" | "dark" | "custom";
export type ReaderLayout = "paginated" | "scrolled";
export type ColumnMode = "auto" | "1" | "2";

export type FontPreset =
  | "book"
  | "newYork"
  | "charter"
  | "iowan"
  | "baskerville"
  | "athelas"
  | "georgia"
  | "palatino"
  | "avenir"
  | "avenirNext"
  | "seravek"
  | "optima"
  | "helvetica"
  | "sans";

export interface ReaderSettings {
  theme: ReaderTheme;
  customBg: string;
  customFg: string;
  layout: ReaderLayout;
  columns: ColumnMode;
  fontFamily: FontPreset;
  /** Percentage scale relative to book default. 100 = Book Default. */
  fontSize: number;
  /** 0 = Book Default; otherwise e.g. 1.2 - 2.2 */
  lineHeight: number;
  /** -1 = Book Default; otherwise em units (0.0 - 1.6) */
  paragraphSpacing: number;
  /** Horizontal page margin in px (per side) */
  marginX: number;
  /** Vertical page margin in px (top & bottom) */
  marginY: number;
  /** Show minimal reading footer (time/pages left + book page count) */
  showFooter: boolean;
  /** Vault-relative destination folder for imported EPUBs (empty = vault root) */
  importFolder: string;
  aiProvider: PureAiProvider;
  aiApiKey: string;
  aiModel: string;
  aiSkills?: PureAiSkill[];
}

export interface BookPosition {
  spineIndex: number;
  /** 0..1 progress within the chapter */
  progress: number;
  /** 0..1 overall book progress */
  overallProgress?: number;
  title?: string;
  author?: string;
  /** Compact JPEG data URI thumbnail for Continue Reading shelf */
  coverThumb?: string;
  updatedAt: number;
}

export interface ReadingGoalsData {
  /** Daily reading goal in minutes */
  dailyGoalMinutes: number;
  /** Local date key "YYYY-MM-DD" -> active reading seconds */
  dailySeconds: Record<string, number>;
  /** Best consecutive-day streak ever achieved */
  bestStreak: number;
}

export interface PluginData {
  settings: ReaderSettings;
  positions: Record<string, BookPosition>;
  goals: ReadingGoalsData;
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: "auto",
  customBg: "#f4f1ea",
  customFg: "#262420",
  layout: "paginated",
  columns: "auto",
  fontFamily: "book",
  fontSize: 100,
  lineHeight: 0,
  paragraphSpacing: -1,
  marginX: 56,
  marginY: 44,
  showFooter: true,
  importFolder: "",
  aiProvider: "gemini",
  aiApiKey: "",
  aiModel: DEFAULT_PURE_AI_MODELS.gemini
};

export const DEFAULT_GOALS: ReadingGoalsData = {
  dailyGoalMinutes: 30,
  dailySeconds: {},
  bestStreak: 0
};

export interface TocItem {
  label: string;
  href: string;
  spineIndex: number;
  fragment: string | null;
  children: TocItem[];
}

export interface SpineItem {
  id: string;
  href: string;
  path: string;
  mediaType: string;
  linear: boolean;
}

export interface SpineMetric {
  startPage: number;
  pages: number;
  words: number;
}

export interface EpubMetadata {
  title: string;
  creator: string;
  language: string;
}

export const FONT_PRESET_STACKS: Record<FontPreset, { label: string; css: string | null }> = {
  book: { label: "Book Default", css: null },
  newYork: { label: "New York", css: "'New York', ui-serif, Georgia, serif" },
  charter: { label: "Charter", css: "'Charter', 'Bitstream Charter', Georgia, serif" },
  iowan: { label: "Iowan Old Style", css: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif" },
  baskerville: { label: "Baskerville", css: "'Baskerville', 'Baskerville Old Face', Georgia, serif" },
  athelas: { label: "Athelas", css: "'Athelas', Georgia, serif" },
  georgia: { label: "Georgia", css: "Georgia, 'Times New Roman', serif" },
  palatino: { label: "Palatino", css: "Palatino, 'Palatino Linotype', 'Book Antiqua', serif" },
  avenir: { label: "Avenir", css: "'Avenir', 'Avenir Next', -apple-system, BlinkMacSystemFont, sans-serif" },
  avenirNext: { label: "Avenir Next", css: "'Avenir Next', 'Avenir', -apple-system, BlinkMacSystemFont, sans-serif" },
  seravek: { label: "Seravek", css: "'Seravek', -apple-system, BlinkMacSystemFont, sans-serif" },
  optima: { label: "Optima", css: "'Optima', 'Segoe UI', sans-serif" },
  helvetica: { label: "Helvetica Neue", css: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
  sans: { label: "System Sans", css: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif" }
};
