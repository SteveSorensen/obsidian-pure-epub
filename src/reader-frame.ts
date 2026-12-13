import { RenderedChapter } from "./epub";
import { FONT_PRESET_STACKS, ReaderSettings } from "./types";

export interface ThemePalette {
  bg: string;
  fg: string;
  muted: string;
  link: string;
  border: string;
  isDark: boolean;
}

export interface ObsidianColors {
  bg: string;
  fg: string;
  muted: string;
  link: string;
}

function isHexDark(hex: string): boolean {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

export function resolveThemePalette(
  settings: Pick<ReaderSettings, "theme" | "customBg" | "customFg">,
  obsidianIsDark: boolean,
  obsidianColors?: ObsidianColors
): ThemePalette {
  const theme = settings.theme;
  if (theme === "auto") {
    const fallbackBg = obsidianIsDark ? "#1e1e1e" : "#ffffff";
    const fallbackFg = obsidianIsDark ? "#dcddde" : "#222222";
    const fallbackMuted = obsidianIsDark ? "#999999" : "#666666";
    const fallbackLink = obsidianIsDark ? "#7aa2f7" : "#0066cc";
    return {
      bg: obsidianColors?.bg || fallbackBg,
      fg: obsidianColors?.fg || fallbackFg,
      muted: obsidianColors?.muted || fallbackMuted,
      link: obsidianColors?.link || fallbackLink,
      border: obsidianIsDark ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.1)",
      isDark: obsidianIsDark
    };
  }

  if (theme === "custom") {
    const bg = settings.customBg || "#f4f1ea";
    const fg = settings.customFg || "#262420";
    const dark = isHexDark(bg);
    return {
      bg,
      fg,
      muted: dark ? "rgba(255, 255, 255, 0.62)" : "rgba(0, 0, 0, 0.54)",
      link: dark ? "#7db2ff" : "#0066cc",
      border: dark ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.12)",
      isDark: dark
    };
  }

  switch (theme) {
    case "sepia":
      return {
        bg: "#efe3cc",
        fg: "#3b2d1f",
        muted: "#7a6650",
        link: "#8b5426",
        border: "rgba(59, 45, 31, 0.16)",
        isDark: false
      };
    case "dark":
      return {
        bg: "#1e1e20",
        fg: "#e5e5e7",
        muted: "#98989f",
        link: "#6ea8fe",
        border: "rgba(255, 255, 255, 0.12)",
        isDark: true
      };
    case "light":
    default:
      return {
        bg: "#f9f6ee",
        fg: "#1d1d1f",
        muted: "#6e6e73",
        link: "#0066cc",
        border: "rgba(29, 29, 31, 0.11)",
        isDark: false
      };
  }
}

export function buildOverrideCss(settings: ReaderSettings, palette: ThemePalette): string {
  const rules: string[] = [];

  // Theme palette variables & base colors
  rules.push(`:root {
    --ev-bg: ${palette.bg};
    --ev-fg: ${palette.fg};
    --ev-muted: ${palette.muted};
    --ev-link: ${palette.link};
    --ev-border: ${palette.border};
    --ev-pad-x: ${settings.marginX}px;
    --ev-pad-y: ${settings.marginY}px;
  }`);

  rules.push(`html, body {
    background-color: ${palette.bg} !important;
    color: ${palette.fg};
  }`);

  // In dark or custom themes, apply chosen text color cleanly across elements
  if (palette.isDark || settings.theme === "custom") {
    rules.push(`body, p, li, dd, dt, blockquote, figcaption, span, div, h1, h2, h3, h4, h5, h6 {
      color: ${palette.fg} !important;
      background-color: transparent !important;
    }
    a, a * { color: ${palette.link} !important; }
    hr { border-color: ${palette.border} !important; }`);
  } else if (settings.theme === "sepia") {
    rules.push(`body, p, li, blockquote { color: ${palette.fg}; }
    a { color: ${palette.link}; }`);
  }

  // Only override typography properties the user explicitly tuned away from Book Default
  const fontPreset = FONT_PRESET_STACKS[settings.fontFamily];
  if (fontPreset && fontPreset.css) {
    rules.push(`body, p, li, dd, dt, blockquote, div {
      font-family: ${fontPreset.css} !important;
    }`);
  }

  if (settings.fontSize !== 100) {
    const scale = settings.fontSize / 100;
    rules.push(`html { font-size: ${Math.round(scale * 100)}% !important; }
    body { font-size: ${scale.toFixed(3)}em; }`);
  }

  if (settings.lineHeight > 0) {
    rules.push(`body, p, li, dd, dt, blockquote, div {
      line-height: ${settings.lineHeight.toFixed(2)} !important;
    }`);
  }

  if (settings.paragraphSpacing >= 0) {
    rules.push(`p {
      margin-top: ${(settings.paragraphSpacing * 0.4).toFixed(2)}em !important;
      margin-bottom: ${settings.paragraphSpacing.toFixed(2)}em !important;
    }`);
  }

  return rules.join("\n");
}

export interface FrameInitPayload {
  settings: ReaderSettings;
  palette: ThemePalette;
  initialProgress: number;
  initialFragment: string | null;
  goToEnd: boolean;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
}

export function buildChapterSrcdoc(chapter: RenderedChapter, init: FrameInitPayload): string {
  const overrideCss = buildOverrideCss(init.settings, init.palette);
  const initJson = JSON.stringify(init).replace(/<\/script/gi, "<\\/script");

  return `<!DOCTYPE html>
<html lang="${chapter.htmlLang || "en"}" dir="${chapter.htmlDir || "ltr"}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${chapter.title.replace(/</g, "&lt;")}</title>
${chapter.headStyles}
<style id="ev-base">
  *, *::before, *::after {
    box-sizing: border-box;
  }
  html {
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
    margin: 0;
    padding: 0;
  }
  img, svg, video, canvas {
    max-width: 100% !important;
    height: auto;
  }
  a {
    cursor: pointer;
  }

  /* Paginated mode */
  html.ev-paginated {
    overflow: hidden !important;
    width: 100vw !important;
    height: 100vh !important;
  }
  html.ev-paginated body {
    margin: 0 !important;
    padding: var(--ev-pad-y) var(--ev-pad-x) !important;
    height: 100vh !important;
    width: 100vw !important;
    max-width: none !important;
    overflow: visible !important;
    column-fill: auto !important;
    column-width: var(--ev-col-width, 600px) !important;
    column-gap: var(--ev-col-gap, 80px) !important;
    will-change: transform;
  }
  html.ev-paginated body.ev-animate {
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  html.ev-paginated img,
  html.ev-paginated svg {
    max-height: calc(100vh - var(--ev-pad-y) * 2 - 20px) !important;
    object-fit: contain;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  html.ev-paginated figure,
  html.ev-paginated pre,
  html.ev-paginated blockquote {
    break-inside: avoid;
  }
  html.ev-paginated h1,
  html.ev-paginated h2,
  html.ev-paginated h3,
  html.ev-paginated h4 {
    break-after: avoid;
    page-break-after: avoid;
  }

  /* Scrolled mode */
  html.ev-scrolled {
    overflow-y: auto !important;
    overflow-x: hidden !important;
    height: auto !important;
  }
  html.ev-scrolled body {
    max-width: min(740px, calc(100vw - var(--ev-pad-x) * 2)) !important;
    margin: 0 auto !important;
    padding: var(--ev-pad-y) var(--ev-pad-x) calc(var(--ev-pad-y) + 56px) !important;
    height: auto !important;
    width: auto !important;
    column-width: auto !important;
    column-count: auto !important;
    transform: none !important;
  }

  .ev-scroll-nav {
    display: none;
    justify-content: space-between;
    align-items: center;
    margin-top: 3.5rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--ev-border);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
    font-size: 13px;
  }
  html.ev-scrolled .ev-scroll-nav {
    display: flex;
  }
  .ev-scroll-nav button {
    background: transparent;
    border: 1px solid var(--ev-border);
    color: var(--ev-muted);
    padding: 6px 14px;
    border-radius: 999px;
    cursor: pointer;
    font-size: 13px;
    transition: opacity 150ms ease, color 150ms ease;
  }
  .ev-scroll-nav button:hover {
    color: var(--ev-fg);
  }
  .ev-scroll-nav button[hidden] {
    visibility: hidden;
    pointer-events: none;
  }
</style>
<style id="ev-overrides">
${overrideCss}
</style>
</head>
<body ${chapter.bodyAttrs}>
${chapter.bodyHtml}
<div class="ev-scroll-nav" id="__ev_scroll_nav">
  <button id="__ev_prev_ch" type="button">← Previous Chapter</button>
  <button id="__ev_next_ch" type="button">Next Chapter →</button>
</div>
<span id="__ev_end_sentinel" style="display:inline-block;width:1px;height:1px;opacity:0;pointer-events:none;"></span>
<script>
(function() {
  var state = ${initJson};
  var settings = state.settings;
  var currentPage = 0;
  var totalPages = 1;
  var stride = window.innerWidth;
  var activeCols = 1;
  var wheelLockUntil = 0;
  var readySent = false;

  function post(type, data) {
    try {
      window.parent.postMessage(Object.assign({ source: "obsidian-pure-epub", type: type }, data || {}), "*");
    } catch (e) {}
  }

  function setupScrollNav() {
    var prevBtn = document.getElementById("__ev_prev_ch");
    var nextBtn = document.getElementById("__ev_next_ch");
    if (prevBtn) {
      prevBtn.hidden = !state.hasPrevChapter;
      prevBtn.addEventListener("click", function(e) {
        e.stopPropagation();
        post("chapter-prev");
      });
    }
    if (nextBtn) {
      nextBtn.hidden = !state.hasNextChapter;
      nextBtn.addEventListener("click", function(e) {
        e.stopPropagation();
        post("chapter-next");
      });
    }
  }

  function computeLayout(preserveProgress) {
    var html = document.documentElement;
    var body = document.body;
    if (!body) return;

    var prevFrac = preserveProgress !== undefined
      ? preserveProgress
      : (totalPages > 1 ? currentPage / (totalPages - 1) : 0);

    if (settings.layout === "scrolled") {
      html.classList.remove("ev-paginated");
      html.classList.add("ev-scrolled");
      body.classList.remove("ev-animate");
      body.style.transform = "none";
      totalPages = 1;
      currentPage = 0;
      reportMetrics();
      return;
    }

    html.classList.remove("ev-scrolled");
    html.classList.add("ev-paginated");

    var vw = Math.max(320, window.innerWidth);
    var padX = Math.min(settings.marginX, Math.floor(vw * 0.18));

    if (settings.columns === "1") {
      activeCols = 1;
    } else if (settings.columns === "2") {
      activeCols = vw >= 720 ? 2 : 1;
    } else {
      activeCols = vw >= 1020 ? 2 : 1;
    }

    var colWidth, colGap;
    if (activeCols === 2) {
      colGap = Math.max(44, Math.round(padX * 1.15));
      colWidth = Math.floor((vw - padX * 2 - colGap) / 2);
      stride = 2 * (colWidth + colGap);
    } else {
      colGap = padX * 2;
      colWidth = vw - padX * 2;
      stride = colWidth + colGap;
    }

    html.style.setProperty("--ev-pad-x", padX + "px");
    html.style.setProperty("--ev-col-width", colWidth + "px");
    html.style.setProperty("--ev-col-gap", colGap + "px");

    // Reset transform to measure true horizontal extent
    body.classList.remove("ev-animate");
    body.style.transform = "translateX(0px)";
    void body.offsetWidth;

    var sentinel = document.getElementById("__ev_end_sentinel");
    var scrollNav = document.getElementById("__ev_scroll_nav");
    if (scrollNav) scrollNav.style.display = "none";

    var maxRight = body.scrollWidth;
    if (sentinel) {
      var rect = sentinel.getBoundingClientRect();
      // Use whichever accurately captures the last painted column without phantom trailing space
      if (rect.right > padX) {
        maxRight = Math.max(rect.right, padX + colWidth);
      }
    }

    var usableWidth = Math.max(1, maxRight - padX - 2);
    totalPages = Math.max(1, Math.ceil(usableWidth / stride));

    if (state.goToEnd && !readySent) {
      currentPage = totalPages - 1;
    } else {
      currentPage = Math.max(0, Math.min(totalPages - 1, Math.round(prevFrac * (totalPages - 1))));
    }

    applyPageTransform(false);
    reportMetrics();
  }

  function applyPageTransform(animate) {
    var body = document.body;
    if (!body || settings.layout !== "paginated") return;
    if (animate) {
      body.classList.add("ev-animate");
    } else {
      body.classList.remove("ev-animate");
    }
    var offset = currentPage * stride;
    body.style.transform = "translateX(" + (-offset) + "px)";
  }

  function reportMetrics() {
    var progress = 0;
    if (settings.layout === "paginated") {
      progress = totalPages > 1 ? currentPage / (totalPages - 1) : 0;
    } else {
      var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      progress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    }
    post("metrics", {
      currentPage: currentPage,
      totalPages: totalPages,
      progress: progress,
      columns: activeCols,
      layout: settings.layout
    });
  }

  function goToPage(pageIndex, animate) {
    if (settings.layout !== "paginated") return;
    if (pageIndex < 0) {
      post("chapter-prev");
      return;
    }
    if (pageIndex >= totalPages) {
      post("chapter-next");
      return;
    }
    currentPage = pageIndex;
    applyPageTransform(animate !== false);
    reportMetrics();
  }

  function jumpToFragment(fragment) {
    if (!fragment) return;
    var el = document.getElementById(fragment) || document.querySelector('[name="' + CSS.escape(fragment) + '"]');
    if (!el) return;
    if (settings.layout === "scrolled") {
      el.scrollIntoView({ behavior: "auto", block: "start" });
      reportMetrics();
      return;
    }
    var body = document.body;
    body.classList.remove("ev-animate");
    body.style.transform = "translateX(0px)";
    var rect = el.getBoundingClientRect();
    var padX = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ev-pad-x")) || 40;
    var page = Math.max(0, Math.min(totalPages - 1, Math.floor(Math.max(0, rect.left - padX) / stride)));
    currentPage = page;
    applyPageTransform(false);
    reportMetrics();
  }

  // Click handling: links, edge tap-to-turn, center click to toggle HUD
  document.addEventListener("click", function(e) {
    // Ignore if user just selected text
    var sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    var link = e.target && e.target.closest ? e.target.closest("a") : null;
    if (link) {
      var epubPath = link.getAttribute("data-epub-path");
      var epubFrag = link.getAttribute("data-epub-fragment");
      if (epubPath || epubFrag) {
        e.preventDefault();
        if (epubPath) {
          post("navigate-href", { path: epubPath, fragment: epubFrag || null });
        } else if (epubFrag) {
          jumpToFragment(epubFrag);
        }
        return;
      }
      var href = link.getAttribute("href");
      if (href && /^https?:/i.test(href)) {
        e.preventDefault();
        post("open-external", { url: href });
        return;
      }
    }

    var vw = window.innerWidth;
    var xRatio = e.clientX / Math.max(1, vw);
    if (settings.layout === "paginated") {
      if (xRatio < 0.16) {
        goToPage(currentPage - 1, true);
        return;
      }
      if (xRatio > 0.84) {
        goToPage(currentPage + 1, true);
        return;
      }
    }
    // Center zone click -> toggle HUD
    post("toggle-hud");
  });

  // Keyboard navigation forwarded even when iframe has focus
  window.addEventListener("keydown", function(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      if (settings.layout === "paginated") {
        goToPage(currentPage + 1, true);
      } else {
        window.scrollBy({ top: window.innerHeight * 0.85, behavior: "smooth" });
      }
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      if (settings.layout === "paginated") {
        goToPage(currentPage - 1, true);
      } else {
        window.scrollBy({ top: -window.innerHeight * 0.85, behavior: "smooth" });
      }
    } else if (e.key === " ") {
      e.preventDefault();
      if (settings.layout === "paginated") {
        goToPage(e.shiftKey ? currentPage - 1 : currentPage + 1, true);
      } else {
        window.scrollBy({ top: (e.shiftKey ? -1 : 1) * window.innerHeight * 0.85, behavior: "smooth" });
      }
    } else if (e.key === "Escape" || e.key === "t" || e.key === "a") {
      post("key", { key: e.key });
    }
  });

  // Smooth debounced wheel paging in paginated mode
  window.addEventListener("wheel", function(e) {
    if (settings.layout !== "paginated") return;
    var delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(delta) < 12) return;
    e.preventDefault();
    var now = Date.now();
    if (now < wheelLockUntil) return;
    wheelLockUntil = now + 280;
    if (delta > 0) {
      goToPage(currentPage + 1, true);
    } else {
      goToPage(currentPage - 1, true);
    }
  }, { passive: false });

  // Scroll progress reporting in scrolled mode
  var scrollTimer = null;
  window.addEventListener("scroll", function() {
    if (settings.layout !== "scrolled") return;
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(reportMetrics, 80);
  }, { passive: true });

  // Receive commands from Obsidian host view
  window.addEventListener("message", function(e) {
    var msg = e.data;
    if (!msg || msg.target !== "obsidian-epub-frame") return;
    if (msg.type === "next-page") {
      goToPage(currentPage + 1, true);
    } else if (msg.type === "prev-page") {
      goToPage(currentPage - 1, true);
    } else if (msg.type === "go-to-progress") {
      if (settings.layout === "paginated") {
        var targetPage = Math.max(0, Math.min(totalPages - 1, Math.round(msg.progress * (totalPages - 1))));
        goToPage(targetPage, false);
      } else {
        var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        window.scrollTo({ top: msg.progress * maxScroll, behavior: "auto" });
        reportMetrics();
      }
    } else if (msg.type === "update-style") {
      var prevProgress = totalPages > 1 ? currentPage / (totalPages - 1) : 0;
      settings = msg.settings;
      var styleEl = document.getElementById("ev-overrides");
      if (styleEl) styleEl.textContent = msg.overrideCss;
      requestAnimationFrame(function() {
        computeLayout(prevProgress);
      });
    } else if (msg.type === "jump-fragment") {
      jumpToFragment(msg.fragment);
    }
  });

  // Resize handling
  var resizeTimer = null;
  window.addEventListener("resize", function() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function() {
      computeLayout();
    }, 60);
  });

  // Initial mount after fonts & images settle
  function initRender() {
    setupScrollNav();
    computeLayout(state.initialProgress || 0);
    if (state.initialFragment) {
      jumpToFragment(state.initialFragment);
    } else if (settings.layout === "scrolled" && state.initialProgress > 0) {
      var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo({ top: state.initialProgress * maxScroll, behavior: "auto" });
      reportMetrics();
    }
    readySent = true;
    post("ready");
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function() {
      requestAnimationFrame(initRender);
    });
  } else {
    window.addEventListener("load", initRender);
  }
})();
</script>
</body>
</html>`;
}
