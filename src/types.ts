export type ReaderTheme = "auto" | "light" | "sepia" | "dark" | "custom";
export type ReaderLayout = "paginated" | "scrolled";
export type ColumnMode = "auto" | "1" | "2";

export type FontPreset =
  | "book"
  | "charter"
  | "iowan"
  | "georgia"
  | "palatino"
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
}

export interface BookPosition {
  spineIndex: number;
  /** 0..1 progress within the chapter */
  progress: number;
  updatedAt: number;
}

export interface PluginData {
  settings: ReaderSettings;
  positions: Record<string, BookPosition>;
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
  marginY: 44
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

export interface EpubMetadata {
  title: string;
  creator: string;
  language: string;
}

export const FONT_PRESET_STACKS: Record<FontPreset, { label: string; css: string | null }> = {
  book: { label: "Book Default", css: null },
  charter: { label: "Charter", css: "'Charter', 'Bitstream Charter', Georgia, serif" },
  iowan: { label: "Iowan Old Style", css: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif" },
  georgia: { label: "Georgia", css: "Georgia, 'Times New Roman', serif" },
  palatino: { label: "Palatino", css: "Palatino, 'Palatino Linotype', 'Book Antiqua', serif" },
  sans: { label: "System Sans", css: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif" }
};
