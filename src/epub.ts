import { unzipSync } from "fflate";
import { EpubMetadata, SpineItem, SpineMetric, TocItem } from "./types";

const CHARS_PER_VIRTUAL_PAGE = 1450;
const WORDS_PER_MINUTE = 250;

const MIME_BY_EXT: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".xhtml": "application/xhtml+xml",
  ".htm": "text/html",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".eot": "application/vnd.ms-fontobject",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm"
};

function guessMime(path: string, fallback = "application/octet-stream"): string {
  const clean = path.split("?")[0].split("#")[0].toLowerCase();
  const dot = clean.lastIndexOf(".");
  if (dot >= 0) {
    const ext = clean.slice(dot);
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  }
  return fallback;
}

function dirname(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx >= 0 ? p.slice(0, idx) : "";
}

export function resolvePath(baseDir: string, relative: string): string {
  const cleaned = relative.split("#")[0].split("?")[0].trim();
  let decoded = cleaned;
  try {
    decoded = decodeURIComponent(cleaned);
  } catch {
    // Keep original if malformed percent-encoding
  }
  const combined = decoded.startsWith("/")
    ? decoded.slice(1)
    : baseDir
      ? `${baseDir}/${decoded}`
      : decoded;

  const parts = combined.split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join("/");
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function parseXml(xml: string): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) {
    return parser.parseFromString(xml, "text/html");
  }
  return doc;
}

function parseXhtmlOrHtml(markup: string): Document {
  const parser = new DOMParser();
  const xhtml = parser.parseFromString(markup, "application/xhtml+xml");
  if (!xhtml.querySelector("parsererror") && xhtml.body) {
    return xhtml;
  }
  return parser.parseFromString(markup, "text/html");
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const all = root.getElementsByTagName("*");
  const matches: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if ((el.localName || el.tagName).toLowerCase() === target) {
      matches.push(el);
    }
  }
  return matches;
}

function extractPlainTextStats(markup: string): { chars: number; words: number } {
  const bodyMatch = /<body[\s\S]*?>([\s\S]*?)<\/body>/i.exec(markup);
  const content = bodyMatch ? bodyMatch[1] : markup;
  const plain = content
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z0-9#]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return { chars: 0, words: 0 };
  const words = plain.split(" ").length;
  return { chars: plain.length, words };
}

export interface RenderedChapter {
  title: string;
  headStyles: string;
  bodyHtml: string;
  bodyAttrs: string;
  htmlLang: string;
  htmlDir: string;
}

export class EpubBook {
  private files: Record<string, Uint8Array>;
  private lowerPathMap: Map<string, string> = new Map();
  private dataUriCache: Map<string, string> = new Map();
  private manifestById: Map<string, { path: string; mediaType: string; properties: string }> = new Map();
  private manifestByPath: Map<string, { id: string; mediaType: string }> = new Map();

  public metadata: EpubMetadata = { title: "Untitled", creator: "", language: "en" };
  public coverDataUri: string | null = null;
  public spine: SpineItem[] = [];
  public toc: TocItem[] = [];
  public spineMetrics: SpineMetric[] = [];
  public totalBookPages = 1;
  private opfDir = "";

  constructor(buffer: ArrayBuffer) {
    this.files = unzipSync(new Uint8Array(buffer));
    for (const key of Object.keys(this.files)) {
      this.lowerPathMap.set(key.toLowerCase(), key);
    }
    this.parsePackage();
    this.computeBookMetrics();
  }

  private getFileBytes(path: string): Uint8Array | null {
    if (this.files[path]) return this.files[path];
    const normalized = path.replace(/^\/+/, "");
    if (this.files[normalized]) return this.files[normalized];
    const lower = this.lowerPathMap.get(normalized.toLowerCase());
    if (lower && this.files[lower]) return this.files[lower];
    try {
      const decoded = decodeURIComponent(normalized);
      if (this.files[decoded]) return this.files[decoded];
      const lowerDecoded = this.lowerPathMap.get(decoded.toLowerCase());
      if (lowerDecoded && this.files[lowerDecoded]) return this.files[lowerDecoded];
    } catch {
      // ignore
    }
    return null;
  }

  private getFileText(path: string): string | null {
    const bytes = this.getFileBytes(path);
    return bytes ? decodeUtf8(bytes) : null;
  }

  private getDataUri(path: string, preferredMime?: string): string | null {
    const cached = this.dataUriCache.get(path);
    if (cached) return cached;

    const bytes = this.getFileBytes(path);
    if (!bytes) return null;

    const manifestMime = this.manifestByPath.get(path)?.mediaType;
    const mime = preferredMime || manifestMime || guessMime(path);
    const uri = `data:${mime};base64,${uint8ToBase64(bytes)}`;
    this.dataUriCache.set(path, uri);
    return uri;
  }

  private parsePackage(): void {
    let opfPath = "";
    const containerXml = this.getFileText("META-INF/container.xml");
    if (containerXml) {
      const containerDoc = parseXml(containerXml);
      const rootfile = getElementsByLocalName(containerDoc, "rootfile")[0];
      opfPath = rootfile?.getAttribute("full-path") || "";
    }
    if (!opfPath) {
      opfPath = Object.keys(this.files).find((k) => k.toLowerCase().endsWith(".opf")) || "";
    }
    if (!opfPath) {
      throw new Error("Could not find OPF package document inside EPUB.");
    }

    this.opfDir = dirname(opfPath);
    const opfText = this.getFileText(opfPath);
    if (!opfText) {
      throw new Error(`Could not read OPF file at ${opfPath}.`);
    }
    const opfDoc = parseXml(opfText);

    const titleEl = getElementsByLocalName(opfDoc, "title")[0];
    const creatorEl = getElementsByLocalName(opfDoc, "creator")[0];
    const langEl = getElementsByLocalName(opfDoc, "language")[0];
    this.metadata = {
      title: titleEl?.textContent?.trim() || "Untitled",
      creator: creatorEl?.textContent?.trim() || "",
      language: langEl?.textContent?.trim() || "en"
    };

    let navPath = "";
    let ncxPath = "";
    let coverPath = "";
    let fallbackCoverPath = "";

    let metaCoverId = "";
    for (const meta of getElementsByLocalName(opfDoc, "meta")) {
      if ((meta.getAttribute("name") || "").toLowerCase() === "cover") {
        metaCoverId = meta.getAttribute("content") || "";
        break;
      }
    }

    const items = getElementsByLocalName(opfDoc, "item");
    for (const item of items) {
      const id = item.getAttribute("id") || "";
      const href = item.getAttribute("href") || "";
      const mediaType = item.getAttribute("media-type") || "";
      const properties = item.getAttribute("properties") || "";
      if (!id || !href) continue;

      const resolved = resolvePath(this.opfDir, href);
      this.manifestById.set(id, { path: resolved, mediaType, properties });
      this.manifestByPath.set(resolved, { id, mediaType });

      const propList = properties.split(/\s+/);
      if (propList.includes("nav")) {
        navPath = resolved;
      }
      if (propList.includes("cover-image")) {
        coverPath = resolved;
      }
      if (!fallbackCoverPath && mediaType.startsWith("image/") && /cover/i.test(`${id} ${href}`)) {
        fallbackCoverPath = resolved;
      }
      if (mediaType === "application/x-dtbncx+xml" || resolved.toLowerCase().endsWith(".ncx")) {
        ncxPath = resolved;
      }
    }

    if (!coverPath && metaCoverId && this.manifestById.has(metaCoverId)) {
      const metaEntry = this.manifestById.get(metaCoverId);
      if (metaEntry && metaEntry.mediaType.startsWith("image/")) {
        coverPath = metaEntry.path;
      }
    }
    if (!coverPath) {
      coverPath = fallbackCoverPath;
    }
    this.coverDataUri = coverPath ? this.getDataUri(coverPath) : null;

    const spineEl = getElementsByLocalName(opfDoc, "spine")[0];
    const tocId = spineEl?.getAttribute("toc");
    if (tocId && this.manifestById.has(tocId)) {
      const tocEntry = this.manifestById.get(tocId);
      if (tocEntry) ncxPath = tocEntry.path;
    }

    const itemrefs = getElementsByLocalName(opfDoc, "itemref");
    for (const ref of itemrefs) {
      const idref = ref.getAttribute("idref");
      if (!idref) continue;
      const entry = this.manifestById.get(idref);
      if (!entry) continue;
      const linear = ref.getAttribute("linear") !== "no";
      this.spine.push({
        id: idref,
        href: entry.path,
        path: entry.path,
        mediaType: entry.mediaType,
        linear
      });
    }

    if (navPath) {
      this.toc = this.parseNavToc(navPath);
    }
    if (this.toc.length === 0 && ncxPath) {
      this.toc = this.parseNcxToc(ncxPath);
    }
    if (this.toc.length === 0) {
      this.toc = this.spine.map((s, i) => ({
        label: `Section ${i + 1}`,
        href: s.path,
        spineIndex: i,
        fragment: null,
        children: []
      }));
    }
  }

  private computeBookMetrics(): void {
    this.spineMetrics = [];
    let runningPage = 1;

    for (const item of this.spine) {
      const text = this.getFileText(item.path) || "";
      const stats = extractPlainTextStats(text);
      const pages = Math.max(1, Math.round(stats.chars / CHARS_PER_VIRTUAL_PAGE));
      this.spineMetrics.push({
        startPage: runningPage,
        pages,
        words: stats.words
      });
      runningPage += pages;
    }

    this.totalBookPages = Math.max(1, runningPage - 1);
  }

  public getStartPage(spineIndex: number): number {
    const metric = this.spineMetrics[spineIndex];
    return metric ? metric.startPage : 1;
  }

  public getBookPage(spineIndex: number, chapterProgress: number): number {
    const metric = this.spineMetrics[spineIndex];
    if (!metric) return 1;
    const clampedProgress = Math.max(0, Math.min(1, chapterProgress));
    const offset = Math.round(clampedProgress * Math.max(0, metric.pages - 1));
    return Math.max(1, Math.min(this.totalBookPages, metric.startPage + offset));
  }

  public getOverallProgress(spineIndex: number, chapterProgress: number): number {
    if (this.totalBookPages <= 1) return 0;
    const current = this.getBookPage(spineIndex, chapterProgress);
    return Math.max(0, Math.min(1, (current - 1) / (this.totalBookPages - 1)));
  }

  public getChapterRemaining(
    spineIndex: number,
    chapterProgress: number,
    currentScreenPage: number,
    totalScreenPages: number,
    layout: "paginated" | "scrolled"
  ): { minutesLeft: number; pagesLeft: number } {
    const metric = this.spineMetrics[spineIndex];
    const remainingFrac = Math.max(0, Math.min(1, 1 - chapterProgress));
    const wordsRemaining = metric ? Math.round(metric.words * remainingFrac) : 0;
    const minutesLeft = wordsRemaining < 25 ? 0 : Math.max(1, Math.ceil(wordsRemaining / WORDS_PER_MINUTE));

    const pagesLeft =
      layout === "paginated"
        ? Math.max(0, totalScreenPages - 1 - currentScreenPage)
        : metric
          ? Math.max(0, Math.round(metric.pages * remainingFrac))
          : 0;

    return { minutesLeft, pagesLeft };
  }

  public findSpineIndex(targetPath: string): number {
    const clean = targetPath.split("#")[0].split("?")[0];
    const lower = clean.toLowerCase();
    return this.spine.findIndex((s) => s.path.toLowerCase() === lower);
  }

  private parseNavToc(navPath: string): TocItem[] {
    const text = this.getFileText(navPath);
    if (!text) return [];
    const doc = parseXhtmlOrHtml(text);
    const navDir = dirname(navPath);

    const navs = getElementsByLocalName(doc, "nav");
    const tocNav =
      navs.find((n) => {
        const epubType = n.getAttribute("epub:type") || n.getAttribute("type") || "";
        return epubType.split(/\s+/).includes("toc");
      }) || navs[0];

    if (!tocNav) return [];
    const ol = Array.from(tocNav.children).find((c) => c.tagName.toLowerCase() === "ol");
    if (!ol) return [];

    const walkOl = (listEl: Element): TocItem[] => {
      const result: TocItem[] = [];
      for (const child of Array.from(listEl.children)) {
        if (child.tagName.toLowerCase() !== "li") continue;
        const link = Array.from(child.children).find((c) => c.tagName.toLowerCase() === "a");
        const span = Array.from(child.children).find((c) => c.tagName.toLowerCase() === "span");
        const nestedOl = Array.from(child.children).find((c) => c.tagName.toLowerCase() === "ol");

        const label = (link?.textContent || span?.textContent || "").replace(/\s+/g, " ").trim();
        const rawHref = link?.getAttribute("href") || "";
        const [hrefPart, fragment] = rawHref.split("#");
        const resolved = hrefPart ? resolvePath(navDir, hrefPart) : "";
        const spineIndex = resolved ? this.findSpineIndex(resolved) : -1;

        const children = nestedOl ? walkOl(nestedOl) : [];
        if (label || children.length > 0) {
          result.push({
            label: label || "Untitled",
            href: resolved,
            spineIndex,
            fragment: fragment || null,
            children
          });
        }
      }
      return result;
    };

    return walkOl(ol);
  }

  private parseNcxToc(ncxPath: string): TocItem[] {
    const text = this.getFileText(ncxPath);
    if (!text) return [];
    const doc = parseXml(text);
    const ncxDir = dirname(ncxPath);
    const navMap = getElementsByLocalName(doc, "navMap")[0];
    if (!navMap) return [];

    const walkPoints = (parent: Element): TocItem[] => {
      const result: TocItem[] = [];
      for (const child of Array.from(parent.children)) {
        if ((child.localName || child.tagName).toLowerCase() !== "navpoint") continue;
        const labelEl = getElementsByLocalName(child, "text")[0];
        const contentEl = Array.from(child.children).find(
          (c) => (c.localName || c.tagName).toLowerCase() === "content"
        );
        const label = labelEl?.textContent?.replace(/\s+/g, " ").trim() || "Untitled";
        const rawSrc = contentEl?.getAttribute("src") || "";
        const [srcPart, fragment] = rawSrc.split("#");
        const resolved = srcPart ? resolvePath(ncxDir, srcPart) : "";
        const spineIndex = resolved ? this.findSpineIndex(resolved) : -1;

        result.push({
          label,
          href: resolved,
          spineIndex,
          fragment: fragment || null,
          children: walkPoints(child)
        });
      }
      return result;
    };

    return walkPoints(navMap);
  }

  private inlineCssResources(cssText: string, cssDir: string, seen = new Set<string>()): string {
    let processed = cssText.replace(
      /@import\s+(?:url\(\s*['"]?([^'")]+)['"]?\s*\)|['"]([^'"]+)['"])\s*([^;]*);/gi,
      (_match, url1: string, url2: string) => {
        const target = (url1 || url2 || "").trim();
        if (!target || /^(https?:|data:)/i.test(target)) return "";
        const resolved = resolvePath(cssDir, target);
        if (seen.has(resolved)) return "";
        seen.add(resolved);
        const imported = this.getFileText(resolved);
        if (!imported) return "";
        return this.inlineCssResources(imported, dirname(resolved), seen);
      }
    );

    processed = processed.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, _quote, rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed || /^(data:|https?:|#|blob:)/i.test(trimmed)) {
        return match;
      }
      const resolved = resolvePath(cssDir, trimmed);
      const dataUri = this.getDataUri(resolved);
      if (!dataUri) return match;
      return `url("${dataUri}")`;
    });

    return processed;
  }

  public renderChapter(spineIndex: number): RenderedChapter {
    const item = this.spine[spineIndex];
    if (!item) {
      return {
        title: this.metadata.title,
        headStyles: "",
        bodyHtml: "<p>Chapter not found.</p>",
        bodyAttrs: "",
        htmlLang: this.metadata.language,
        htmlDir: "ltr"
      };
    }

    const rawMarkup = this.getFileText(item.path);
    if (!rawMarkup) {
      return {
        title: this.metadata.title,
        headStyles: "",
        bodyHtml: `<p>Could not read chapter: ${item.path}</p>`,
        bodyAttrs: "",
        htmlLang: this.metadata.language,
        htmlDir: "ltr"
      };
    }

    const chapterDir = dirname(item.path);
    const doc = parseXhtmlOrHtml(rawMarkup);

    const htmlEl = doc.documentElement;
    const htmlLang = htmlEl?.getAttribute("lang") || htmlEl?.getAttribute("xml:lang") || this.metadata.language;
    const htmlDir = htmlEl?.getAttribute("dir") || "ltr";
    const docTitle = doc.querySelector("title")?.textContent?.trim() || this.metadata.title;

    const styleBlocks: string[] = [];
    const links = Array.from(doc.querySelectorAll('link[rel~="stylesheet"]'));
    for (const link of links) {
      const href = link.getAttribute("href");
      if (!href || /^https?:/i.test(href)) continue;
      const cssPath = resolvePath(chapterDir, href);
      const cssText = this.getFileText(cssPath);
      if (cssText) {
        const inlined = this.inlineCssResources(cssText, dirname(cssPath), new Set([cssPath]));
        styleBlocks.push(`<style data-epub-publisher="${cssPath.replace(/"/g, "&quot;")}">\n${inlined}\n</style>`);
      }
    }

    const inlineStyles = Array.from(doc.querySelectorAll("style"));
    for (const st of inlineStyles) {
      const rawCss = st.textContent || "";
      if (rawCss.trim()) {
        const inlined = this.inlineCssResources(rawCss, chapterDir);
        styleBlocks.push(`<style data-epub-publisher="inline">\n${inlined}\n</style>`);
      }
      st.remove();
    }

    for (const script of Array.from(doc.querySelectorAll("script"))) {
      script.remove();
    }

    const body = doc.body;
    if (body) {
      for (const img of Array.from(body.querySelectorAll("img"))) {
        const src = img.getAttribute("src");
        if (src && !/^(data:|https?:)/i.test(src)) {
          const resolved = resolvePath(chapterDir, src);
          const uri = this.getDataUri(resolved);
          if (uri) img.setAttribute("src", uri);
        }
      }

      for (const svgImg of getElementsByLocalName(body, "image")) {
        const href = svgImg.getAttribute("href") || svgImg.getAttribute("xlink:href");
        if (href && !/^(data:|https?:)/i.test(href)) {
          const resolved = resolvePath(chapterDir, href);
          const uri = this.getDataUri(resolved);
          if (uri) {
            svgImg.setAttribute("href", uri);
            svgImg.setAttribute("xlink:href", uri);
          }
        }
      }

      for (const el of Array.from(body.querySelectorAll("[style]"))) {
        const styleVal = el.getAttribute("style");
        if (styleVal && styleVal.includes("url(")) {
          el.setAttribute("style", this.inlineCssResources(styleVal, chapterDir));
        }
      }

      for (const a of Array.from(body.querySelectorAll("a[href]"))) {
        const href = a.getAttribute("href") || "";
        if (!href || /^(https?:|mailto:|tel:)/i.test(href)) continue;
        if (href.startsWith("#")) {
          a.setAttribute("data-epub-fragment", href.slice(1));
        } else {
          const [pathPart, frag] = href.split("#");
          const resolved = resolvePath(chapterDir, pathPart);
          a.setAttribute("data-epub-path", resolved);
          if (frag) a.setAttribute("data-epub-fragment", frag);
        }
      }
    }

    const bodyAttrsParts: string[] = [];
    if (body) {
      const cls = body.getAttribute("class");
      const id = body.getAttribute("id");
      const style = body.getAttribute("style");
      if (cls) bodyAttrsParts.push(`class="${cls.replace(/"/g, "&quot;")}"`);
      if (id) bodyAttrsParts.push(`id="${id.replace(/"/g, "&quot;")}"`);
      if (style) bodyAttrsParts.push(`style="${style.replace(/"/g, "&quot;")}"`);
    }

    let bodyHtml = "";
    if (body) {
      const wrapper = createDiv();
      for (const node of Array.from(body.childNodes)) {
        wrapper.appendChild(document.importNode(node, true));
      }
      bodyHtml = wrapper.innerHTML;
    }

    return {
      title: docTitle,
      headStyles: styleBlocks.join("\n"),
      bodyHtml,
      bodyAttrs: bodyAttrsParts.join(" "),
      htmlLang,
      htmlDir
    };
  }

  public getChapterLabel(spineIndex: number): string {
    let bestLabel = "";
    const walk = (items: TocItem[]) => {
      for (const item of items) {
        if (item.spineIndex >= 0 && item.spineIndex <= spineIndex) {
          bestLabel = item.label;
        }
        if (item.children.length > 0) walk(item.children);
      }
    };
    walk(this.toc);
    return bestLabel || this.metadata.title;
  }
}
