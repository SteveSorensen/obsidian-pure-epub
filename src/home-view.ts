import { ItemView, Platform, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type EPUBViewerPlugin from "./main";

export const EPUB_HOME_VIEW_TYPE = "pure-epub-home-view";

type StatsRange = "week" | "month" | "year";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatReadingClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatDurationHuman(totalSeconds: number): string {
  const mins = Math.round(Math.max(0, totalSeconds) / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export class PureEpubHomeView extends ItemView {
  private plugin: EPUBViewerPlugin;
  private editingGoal = false;
  private confirmingResetShelf = false;
  private statsRange: StatsRange = "week";
  private periodOffset = 0;
  private heatmapYear: number = new Date().getFullYear();

  constructor(leaf: WorkspaceLeaf, plugin: EPUBViewerPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return EPUB_HOME_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Pure EPUB";
  }

  getIcon(): string {
    return "book-open";
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("ev-home-content", "brazzai-scope");
    const stopMobileDrawerSwipe = (e: TouchEvent) => {
      if (!Platform.isMobile && !document.body.classList.contains("is-mobile")) return;
      e.stopPropagation();
    };
    this.registerDomEvent(this.contentEl, "touchstart", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchmove", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchend", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchcancel", stopMobileDrawerSwipe, { passive: true });
    this.render();
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }

  public render(): void {
    this.contentEl.empty();
    const wrap = this.contentEl.createDiv({ cls: "ev-home-wrap" });

    // Top Header
    const header = wrap.createDiv({ cls: "ev-home-header" });
    header.createDiv({ cls: "ev-home-brand", text: "Pure EPUB" });
    const actions = header.createDiv({ cls: "ev-home-actions" });

    const importBtn = actions.createEl("button", {
      cls: "ev-home-secondary-btn",
      attr: { type: "button" }
    });
    const importIcon = importBtn.createSpan({ cls: "ev-btn-icon" });
    setIcon(importIcon, "folder-plus");
    importBtn.createSpan({ text: "Import EPUB" });
    importBtn.addEventListener("click", () => {
      void this.plugin.importEpubFiles();
    });

    // Reading Goals Hero (Apple Books–inspired)
    const goalsSec = wrap.createDiv({ cls: "ev-goals-section" });
    goalsSec.createEl("h2", { cls: "ev-goals-heading", text: "Reading Goals" });
    goalsSec.createEl("p", {
      cls: "ev-goals-subtitle",
      text: "Find a great book, set a goal, and make reading a daily habit."
    });

    const todaySec = this.plugin.getTodayReadingSeconds();
    const goalMins = this.plugin.goals.dailyGoalMinutes;
    const goalSec = Math.max(60, goalMins * 60);
    const ratio = Math.max(0, Math.min(1, todaySec / goalSec));

    const arcWrap = goalsSec.createDiv({ cls: "ev-arc-wrap" });

    const svg = arcWrap.createSvg("svg", {
      cls: "ev-arc-svg",
      attr: { viewBox: "0 0 280 156", "aria-hidden": "true" }
    });

    const radius = 116;
    const halfCircumference = Math.PI * radius;
    const arcPath = "M 24 136 A 116 116 0 0 1 256 136";

    svg.createSvg("path", {
      cls: "ev-arc-track",
      attr: {
        d: arcPath,
        fill: "none",
        "stroke-width": "7",
        "stroke-linecap": "round"
      }
    });

    const progressOffset = halfCircumference * (1 - ratio);
    svg.createSvg("path", {
      cls: "ev-arc-fill",
      attr: {
        d: arcPath,
        fill: "none",
        "stroke-width": "7",
        "stroke-linecap": "round",
        "stroke-dasharray": String(halfCircumference.toFixed(2)),
        "stroke-dashoffset": String(progressOffset.toFixed(2))
      }
    });

    const arcCenter = arcWrap.createDiv({ cls: "ev-arc-center" });
    arcCenter.createDiv({ cls: "ev-arc-label", text: "Today’s Reading" });
    arcCenter.createDiv({ cls: "ev-arc-clock", text: formatReadingClock(todaySec) });

    const goalTrigger = arcCenter.createEl("button", {
      cls: "ev-goal-trigger",
      text: `of your ${goalMins}-minute goal ›`,
      attr: { type: "button", title: "Adjust daily reading goal" }
    });
    goalTrigger.addEventListener("click", () => {
      this.editingGoal = !this.editingGoal;
      this.render();
    });

    if (this.editingGoal) {
      const editor = goalsSec.createDiv({ cls: "ev-goal-editor" });
      const presets = [15, 30, 45, 60, 90];
      const presetRow = editor.createDiv({ cls: "ev-goal-presets" });
      for (const mins of presets) {
        const pBtn = presetRow.createEl("button", {
          cls: mins === goalMins ? "ev-goal-chip is-active" : "ev-goal-chip",
          text: `${mins}m`,
          attr: { type: "button" }
        });
        pBtn.addEventListener("click", () => {
          this.plugin.setDailyGoalMinutes(mins);
          this.editingGoal = false;
          this.render();
        });
      }
      const customWrap = editor.createDiv({ cls: "ev-goal-custom" });
      const customInput = customWrap.createEl("input", {
        cls: "ev-goal-input",
        attr: { type: "number", min: "1", max: "600", value: String(goalMins), "aria-label": "Custom daily goal in minutes" }
      });
      const saveBtn = customWrap.createEl("button", {
        cls: "ev-goal-save",
        text: "Save",
        attr: { type: "button" }
      });
      const commitCustom = () => {
        const parsed = Math.max(1, Math.min(600, Math.round(Number(customInput.value) || goalMins)));
        this.plugin.setDailyGoalMinutes(parsed);
        this.editingGoal = false;
        this.render();
      };
      saveBtn.addEventListener("click", commitCustom);
      customInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commitCustom();
      });
    }

    // Primary CTA Button (Continue Reading or Import EPUB)
    const recentBooks = this.plugin.getRecentBooks();
    const latestBook = recentBooks[0] || null;
    const ctaBtn = goalsSec.createEl("button", {
      cls: "ev-primary-cta",
      text: latestBook ? "Continue Reading" : "Import an EPUB",
      attr: { type: "button" }
    });
    ctaBtn.addEventListener("click", () => {
      if (latestBook) {
        void this.openBookFile(latestBook.file);
      } else {
        void this.plugin.importEpubFiles();
      }
    });

    // 7-day Streak Strip (S M T W T F S)
    const weekDays = this.plugin.getCurrentWeekStatus();
    const weekRow = goalsSec.createDiv({ cls: "ev-week-row" });
    for (const day of weekDays) {
      const clsParts = ["ev-week-dot"];
      if (day.completed) clsParts.push("is-completed");
      else if (day.isToday) clsParts.push("is-today");
      else if (day.isPast) clsParts.push("is-past");
      else clsParts.push("is-future");

      weekRow.createDiv({
        cls: clsParts.join(" "),
        text: day.label,
        attr: { title: `${day.dateKey}: ${Math.round(day.seconds / 60)} min` }
      });
    }

    const currentStreak = this.plugin.getCurrentStreak();
    const bestStreak = this.plugin.goals.bestStreak;

    const streakBlock = goalsSec.createDiv({ cls: "ev-streak-block" });
    streakBlock.createDiv({
      cls: "ev-streak-current",
      text:
        currentStreak > 0
          ? `${currentStreak}-day streak`
          : "Start a new streak"
    });
    if (bestStreak > 0) {
      streakBlock.createDiv({
        cls: "ev-streak-record",
        text: `Your record is ${bestStreak} ${bestStreak === 1 ? "day" : "days"}.`
      });
    }

    // Continue Reading Shelf
    if (recentBooks.length > 0) {
      const shelfSec = wrap.createDiv({ cls: "ev-shelf-section" });
      const shelfHeader = shelfSec.createDiv({ cls: "ev-shelf-header" });
      shelfHeader.createEl("h3", { cls: "ev-shelf-heading", text: "Continue Reading" });

      const shelfActions = shelfHeader.createDiv({ cls: "ev-shelf-actions" });
      if (this.confirmingResetShelf) {
        const confirmBtn = shelfActions.createEl("button", {
          cls: "ev-shelf-reset-confirm",
          text: "Confirm Reset",
          attr: { type: "button" }
        });
        confirmBtn.addEventListener("click", () => {
          this.confirmingResetShelf = false;
          this.plugin.clearAllBookPositions();
        });
        const cancelBtn = shelfActions.createEl("button", {
          cls: "ev-shelf-reset-btn",
          text: "Cancel",
          attr: { type: "button" }
        });
        cancelBtn.addEventListener("click", () => {
          this.confirmingResetShelf = false;
          this.render();
        });
      } else {
        const resetBtn = shelfActions.createEl("button", {
          cls: "ev-shelf-reset-btn",
          text: "Reset",
          attr: { type: "button", title: "Clear Continue Reading list and saved positions" }
        });
        resetBtn.addEventListener("click", () => {
          this.confirmingResetShelf = true;
          this.render();
        });
      }

      const grid = shelfSec.createDiv({ cls: "ev-shelf-grid" });

      for (const entry of recentBooks.slice(0, 8)) {
        const cardWrap = grid.createDiv({ cls: "ev-book-card-wrap" });
        const card = cardWrap.createEl("button", {
          cls: "ev-book-card",
          attr: { type: "button" }
        });

        if (entry.position.coverThumb) {
          card.createEl("img", {
            cls: "ev-book-card-cover",
            attr: { src: entry.position.coverThumb, alt: "" }
          });
        } else {
          const placeholder = card.createDiv({ cls: "ev-book-card-cover-placeholder" });
          setIcon(placeholder, "book-open");
        }

        const body = card.createDiv({ cls: "ev-book-card-body" });
        body.createDiv({
          cls: "ev-book-card-title",
          text: entry.position.title || entry.file.basename
        });
        if (entry.position.author) {
          body.createDiv({
            cls: "ev-book-card-author",
            text: entry.position.author
          });
        }
        const pct = Math.round((entry.position.overallProgress ?? entry.position.progress ?? 0) * 100);
        const progRow = body.createDiv({ cls: "ev-book-card-progress" });
        const bar = progRow.createDiv({ cls: "ev-book-card-bar" });
        const fill = bar.createDiv({ cls: "ev-book-card-bar-fill" });
        fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
        progRow.createSpan({ cls: "ev-book-card-pct", text: `${pct}%` });

        card.addEventListener("click", () => {
          void this.openBookFile(entry.file);
        });

        const removeBtn = cardWrap.createEl("button", {
          cls: "ev-book-card-remove",
          attr: { type: "button", "aria-label": "Remove from Continue Reading", title: "Remove from Continue Reading" }
        });
        setIcon(removeBtn, "x");
        removeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.plugin.removeBookPosition(entry.file.path);
        });
      }
    }

    // Reading Statistics (Apple-styled Readest analytics)
    this.renderReadingStatistics(wrap);
  }

  private renderReadingStatistics(parent: HTMLElement): void {
    const statsSec = parent.createDiv({ cls: "ev-stats-section" });
    statsSec.createEl("h3", { cls: "ev-shelf-heading", text: "Reading Statistics" });

    const grid = statsSec.createDiv({ cls: "ev-stats-grid" });
    this.renderReadingTimeCard(grid);
    this.renderActivityHeatmapCard(grid);
  }

  private renderReadingTimeCard(parent: HTMLElement): void {
    const card = parent.createDiv({ cls: "ev-stats-card" });

    // Segmented Week / Month / Year control
    const segRow = card.createDiv({ cls: "ev-stats-segmented" });
    const ranges: { id: StatsRange; label: string }[] = [
      { id: "week", label: "Week" },
      { id: "month", label: "Month" },
      { id: "year", label: "Year" }
    ];
    for (const r of ranges) {
      const btn = segRow.createEl("button", {
        cls: this.statsRange === r.id ? "ev-stats-seg-btn is-active" : "ev-stats-seg-btn",
        text: r.label,
        attr: { type: "button" }
      });
      btn.addEventListener("click", () => {
        if (this.statsRange !== r.id) {
          this.statsRange = r.id;
          this.periodOffset = 0;
          this.render();
        }
      });
    }

    const { label, bars, totalSec, avgSec } = this.computeTimeSeries();

    // Period header with < > navigation
    const periodRow = card.createDiv({ cls: "ev-stats-period-row" });
    periodRow.createSpan({ cls: "ev-stats-period-label", text: label });
    const navGroup = periodRow.createDiv({ cls: "ev-stats-nav-group" });

    const prevBtn = navGroup.createEl("button", {
      cls: "ev-stats-nav-btn",
      attr: { type: "button", "aria-label": "Previous period" }
    });
    setIcon(prevBtn, "chevron-left");
    prevBtn.addEventListener("click", () => {
      this.periodOffset -= 1;
      this.render();
    });

    const nextBtn = navGroup.createEl("button", {
      cls: "ev-stats-nav-btn",
      attr: { type: "button", "aria-label": "Next period" }
    });
    if (this.periodOffset >= 0) {
      nextBtn.setAttribute("disabled", "true");
    }
    setIcon(nextBtn, "chevron-right");
    nextBtn.addEventListener("click", () => {
      if (this.periodOffset < 0) {
        this.periodOffset += 1;
        this.render();
      }
    });

    // Total & Daily Average
    const summary = card.createDiv({ cls: "ev-stats-summary" });
    summary.createDiv({ cls: "ev-stats-total", text: formatDurationHuman(totalSec) });
    summary.createDiv({
      cls: "ev-stats-avg",
      text: `Daily average ${formatDurationHuman(avgSec)}`
    });

    // Bar chart
    const goalSec = Math.max(60, this.plugin.goals.dailyGoalMinutes * 60);
    const maxVal = Math.max(
      this.statsRange === "year" ? goalSec * 7 : goalSec,
      ...bars.map((b) => b.seconds),
      60
    );

    const chartWrap = card.createDiv({
      cls: this.statsRange === "month" ? "ev-bar-chart is-dense" : "ev-bar-chart"
    });

    // Subtle daily goal reference line for Week & Month views
    if (this.statsRange !== "year") {
      const goalPct = Math.max(6, Math.min(96, (goalSec / maxVal) * 100));
      const goalLine = chartWrap.createDiv({ cls: "ev-bar-goal-line" });
      goalLine.style.bottom = `${goalPct}%`;
      goalLine.setAttribute("title", `Daily goal: ${this.plugin.goals.dailyGoalMinutes}m`);
    }

    const barsRow = chartWrap.createDiv({ cls: "ev-bar-columns" });
    for (const bar of bars) {
      const col = barsRow.createDiv({ cls: "ev-bar-col" });
      const track = col.createDiv({ cls: "ev-bar-track" });
      const fill = track.createDiv({
        cls: bar.isCurrent ? "ev-bar-fill is-current" : "ev-bar-fill"
      });
      const heightPct = bar.seconds > 0 ? Math.max(4, Math.min(100, (bar.seconds / maxVal) * 100)) : 0;
      fill.style.height = `${heightPct}%`;
      track.setAttribute("title", `${bar.tooltip}: ${formatDurationHuman(bar.seconds)}`);

      col.createDiv({
        cls: bar.isCurrent ? "ev-bar-label is-current" : "ev-bar-label",
        text: bar.shortLabel
      });
    }
  }

  private computeTimeSeries(): {
    label: string;
    bars: { shortLabel: string; tooltip: string; seconds: number; isCurrent: boolean }[];
    totalSec: number;
    avgSec: number;
  } {
    const daily = this.plugin.goals.dailySeconds;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = formatDateKey(today);

    if (this.statsRange === "week") {
      const dayLabels = ["S", "M", "T", "W", "T", "F", "S"];
      const sunday = new Date(today);
      sunday.setDate(today.getDate() - today.getDay() + this.periodOffset * 7);
      const saturday = new Date(sunday);
      saturday.setDate(sunday.getDate() + 6);

      const bars: { shortLabel: string; tooltip: string; seconds: number; isCurrent: boolean }[] = [];
      let totalSec = 0;
      let elapsedDays = 0;

      for (let i = 0; i < 7; i++) {
        const d = new Date(sunday);
        d.setDate(sunday.getDate() + i);
        const key = formatDateKey(d);
        const secs = daily[key] || 0;
        totalSec += secs;
        if (d.getTime() <= today.getTime()) elapsedDays++;
        bars.push({
          shortLabel: dayLabels[i],
          tooltip: `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`,
          seconds: secs,
          isCurrent: key === todayKey
        });
      }

      const sameMonth = sunday.getMonth() === saturday.getMonth();
      const label = sameMonth
        ? `${MONTH_SHORT[sunday.getMonth()]} ${sunday.getDate()} – ${saturday.getDate()}, ${saturday.getFullYear()}`
        : `${MONTH_SHORT[sunday.getMonth()]} ${sunday.getDate()} – ${MONTH_SHORT[saturday.getMonth()]} ${saturday.getDate()}, ${saturday.getFullYear()}`;

      return {
        label,
        bars,
        totalSec,
        avgSec: elapsedDays > 0 ? totalSec / elapsedDays : 0
      };
    }

    if (this.statsRange === "month") {
      const target = new Date(today.getFullYear(), today.getMonth() + this.periodOffset, 1);
      const year = target.getFullYear();
      const month = target.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      const bars: { shortLabel: string; tooltip: string; seconds: number; isCurrent: boolean }[] = [];
      let totalSec = 0;
      let elapsedDays = 0;

      for (let day = 1; day <= daysInMonth; day++) {
        const d = new Date(year, month, day);
        const key = formatDateKey(d);
        const secs = daily[key] || 0;
        totalSec += secs;
        if (d.getTime() <= today.getTime()) elapsedDays++;
        const showTick = day === 1 || day === 8 || day === 15 || day === 22 || day === daysInMonth;
        bars.push({
          shortLabel: showTick ? String(day) : "",
          tooltip: `${MONTH_SHORT[month]} ${day}`,
          seconds: secs,
          isCurrent: key === todayKey
        });
      }

      return {
        label: `${MONTH_LONG[month]} ${year}`,
        bars,
        totalSec,
        avgSec: elapsedDays > 0 ? totalSec / elapsedDays : 0
      };
    }

    // Year view: 12 monthly bars
    const year = today.getFullYear() + this.periodOffset;
    const bars: { shortLabel: string; tooltip: string; seconds: number; isCurrent: boolean }[] = [];
    let totalSec = 0;
    let elapsedDays = 0;

    for (let m = 0; m < 12; m++) {
      const daysInMonth = new Date(year, m + 1, 0).getDate();
      let monthSec = 0;
      for (let day = 1; day <= daysInMonth; day++) {
        const d = new Date(year, m, day);
        const key = formatDateKey(d);
        monthSec += daily[key] || 0;
        if (d.getTime() <= today.getTime()) elapsedDays++;
      }
      totalSec += monthSec;
      bars.push({
        shortLabel: MONTH_SHORT[m][0],
        tooltip: `${MONTH_LONG[m]} ${year}`,
        seconds: monthSec,
        isCurrent: year === today.getFullYear() && m === today.getMonth()
      });
    }

    return {
      label: String(year),
      bars,
      totalSec,
      avgSec: elapsedDays > 0 ? totalSec / elapsedDays : 0
    };
  }

  private renderActivityHeatmapCard(parent: HTMLElement): void {
    const card = parent.createDiv({ cls: "ev-stats-card" });
    const currentYear = new Date().getFullYear();

    // Year header
    const periodRow = card.createDiv({ cls: "ev-stats-period-row" });
    periodRow.createSpan({ cls: "ev-stats-period-label", text: `Activity · ${this.heatmapYear}` });
    const navGroup = periodRow.createDiv({ cls: "ev-stats-nav-group" });

    const prevBtn = navGroup.createEl("button", {
      cls: "ev-stats-nav-btn",
      attr: { type: "button", "aria-label": "Previous year" }
    });
    setIcon(prevBtn, "chevron-left");
    prevBtn.addEventListener("click", () => {
      this.heatmapYear -= 1;
      this.render();
    });

    const nextBtn = navGroup.createEl("button", {
      cls: "ev-stats-nav-btn",
      attr: { type: "button", "aria-label": "Next year" }
    });
    if (this.heatmapYear >= currentYear) {
      nextBtn.setAttribute("disabled", "true");
    }
    setIcon(nextBtn, "chevron-right");
    nextBtn.addEventListener("click", () => {
      if (this.heatmapYear < currentYear) {
        this.heatmapYear += 1;
        this.render();
      }
    });

    // Split year into Jan-Jun and Jul-Dec halves so it fits cleanly without scrolling
    const daily = this.plugin.goals.dailySeconds;
    const goalSec = Math.max(60, this.plugin.goals.dailyGoalMinutes * 60);
    let yearTotalSec = 0;

    const getLevel = (secs: number): number => {
      if (secs <= 0) return 0;
      const ratio = secs / goalSec;
      if (ratio < 0.35) return 1;
      if (ratio < 0.7) return 2;
      if (ratio < 1.0) return 3;
      return 4;
    };

    const renderHalf = (startMonth: number, endMonth: number) => {
      const halfWrap = card.createDiv({ cls: "ev-heatmap-half" });
      const monthsRow = halfWrap.createDiv({ cls: "ev-heatmap-months" });
      for (let m = startMonth; m <= endMonth; m++) {
        monthsRow.createSpan({ cls: "ev-heatmap-month-label", text: MONTH_SHORT[m] });
      }

      const startDate = new Date(this.heatmapYear, startMonth, 1);
      const endDate = new Date(this.heatmapYear, endMonth + 1, 0);

      // Pad start back to Sunday
      const gridStart = new Date(startDate);
      gridStart.setDate(startDate.getDate() - startDate.getDay());

      const gridEl = halfWrap.createDiv({ cls: "ev-heatmap-grid" });
      const cursor = new Date(gridStart);
      while (cursor.getTime() <= endDate.getTime()) {
        const weekCol = gridEl.createDiv({ cls: "ev-heatmap-week" });
        for (let dow = 0; dow < 7; dow++) {
          const inRange =
            cursor.getFullYear() === this.heatmapYear &&
            cursor.getMonth() >= startMonth &&
            cursor.getMonth() <= endMonth;

          if (!inRange) {
            weekCol.createDiv({ cls: "ev-heatmap-cell is-pad" });
          } else {
            const key = formatDateKey(cursor);
            const secs = daily[key] || 0;
            yearTotalSec += secs;
            const lvl = getLevel(secs);
            weekCol.createDiv({
              cls: `ev-heatmap-cell ev-heat-${lvl}`,
              attr: {
                title: `${MONTH_SHORT[cursor.getMonth()]} ${cursor.getDate()}, ${this.heatmapYear}: ${formatDurationHuman(secs)}`
              }
            });
          }
          cursor.setDate(cursor.getDate() + 1);
        }
      }
    };

    renderHalf(0, 5);
    renderHalf(6, 11);

    // Footer: yearly total + Less/More legend
    const footer = card.createDiv({ cls: "ev-heatmap-footer" });
    footer.createSpan({
      cls: "ev-heatmap-total",
      text: `${formatDurationHuman(yearTotalSec)} in ${this.heatmapYear}`
    });

    const legend = footer.createDiv({ cls: "ev-heatmap-legend" });
    legend.createSpan({ text: "Less" });
    for (let lvl = 0; lvl <= 4; lvl++) {
      legend.createDiv({ cls: `ev-heatmap-cell ev-heat-${lvl}` });
    }
    legend.createSpan({ text: "More" });
  }

  private async openBookFile(file: TFile): Promise<void> {
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
  }
}
