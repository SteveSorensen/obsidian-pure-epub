---
name: qa-test-plan
description: Run a comprehensive live Obsidian UI QA test pass for Pure EPUB inside the Sandbox vault, verifying library view, chapter reading, appearance controls, highlights, goals, unified AI skills, and reload persistence.
---

# Pure EPUB — Live UI QA Test Plan

Use this skill whenever asked to QA, smoke-test, or verify **Pure EPUB** before a release or after significant UI/feature changes.

## Non-Negotiable Rules

1. **Test ONLY in `/Users/Steve/GitHub/Sandbox`** — never run automated QA mutations against `/Users/Steve/GitHub/Phoenix`.
2. **Build & deploy fresh first:**
   ```bash
   cd /Users/Steve/GitHub/PureEPUB && npx tsc --noEmit --skipLibCheck --noUnusedLocals && npm run build && cp main.js manifest.json styles.css /Users/Steve/GitHub/Sandbox/.obsidian/plugins/pure-epub/
   ```
   Then reload Obsidian (or disable/re-enable `pure-epub`) so the live test runs the exact built bundle.
3. **Zero Console Errors:** Monitor Obsidian's DevTools console throughout the run; any uncaught exception or rejected promise is a failure.
4. **Always Clean Up:** Remove any temporary QA highlights, book note insertions, or custom test AI skills before finishing.

## Automated Static & Obsidian Scanner Checks (Run First)

```bash
cd /Users/Steve/GitHub/PureEPUB \
  && npx tsc --noEmit --skipLibCheck --noUnusedLocals \
  && npm run build \
  && ./node_modules/.bin/esbuild styles.css --log-level=warning >/dev/null \
  && ! rg -n "!important|transition: all|:has\(|text-decoration-(color|thickness|style)" styles.css \
  && node -e 'const fs=require("fs");const lines=fs.readFileSync("styles.css","utf8").split("\n");const stack=[];let c=false;for(let i=0;i<lines.length;i++){let l=lines[i];if(c){const e=l.indexOf("*/");if(e!==-1){l=l.slice(e+2);c=false;}else continue;}l=l.replace(/\/\*[\s\S]*?\*\//g,"");const s=l.indexOf("/*");if(s!==-1){l=l.slice(0,s);c=true;}for(const ch of l){if(ch==="{")stack.push(new Set());else if(ch==="}")stack.pop();}const cur=stack[stack.length-1];if(cur&&!l.includes("{")&&!l.includes("}")){const m=l.match(/^\s*([a-zA-Z-]+)\s*:/);if(m){const p=m[1].toLowerCase();if(cur.has(p)){console.error(`styles.css:${i+1} duplicate ${p}`);process.exit(1);}cur.add(p);}}}' \
  && ! rg -n "innerHTML|outerHTML|document\.createElement\(|document\.createDocumentFragment\(|activeLeaf" src/ \
  && ! rg -n 'createEl\(["'\''](div|span)["'\'']' src/ \
  && ! rg -n "instanceof HTML(Input|TextArea|Select)Element" src/ \
  && ! rg -P -n "(?<!\.)\brequestAnimationFrame\(" src/ \
  && ! rg -n "\.style\.[a-zA-Z]+\s*=\s*(\"|'|true|false)" src/ \
  && ! rg -n '(\\x[01][0-9a-fA-F]|\\u00[01][0-9a-fA-F]|\\u\{0?[01][0-9a-fA-F]\})' src/ \
  && ! rg -n '^\s*display\(\)\s*:\s*void|\bthis\.display\(\)' src/ \
  && ! rg -P -n '^\s*(?!await\s+|void\s+|return\s+)[a-zA-Z0-9_.]*workspace\.revealLeaf\(' src/ \
  && ! rg -n "\.\./" package-lock.json \
  && node -e 'const m=require("./manifest.json"); const [maj,min]=m.minAppVersion.split(".").map(Number); if(m.description.length>250 || /obsidian/i.test(m.description) || maj<1 || (maj===1 && min<13)) process.exit(1);'
```

*(Whenever Obsidian's community scanner or review bot flags a new warning/error, add a matching automated check here and in `AGENTS.md` across `PureTasks`, `PureNode`, and `PureEPUB`. For shared design tokens/components or `src/aiKit/` fixes, edit in `/Users/Steve/GitHub/StyleGuide` — including `StyleGuide/kits/ai/` — and sync via `scripts/sync.mjs` or `scripts/sync-ai-kit.mjs`.)*

---

## Test Matrix

### 1. Library & Opening Books
- Open the **Pure EPUB** Library / Home view and verify book covers, titles, and reading progress render cleanly in both **Light** and **Dark** mode.
- Open an `.epub` book and verify the first/resumed chapter renders cleanly inside the reader iframe with zero clipped margins or broken images.

### 2. Navigation, TOC & Position Persistence
- Open the **Table of Contents** drawer, jump to another chapter, and step forward/backward through chapters.
- Reload Obsidian and reopen the same book → verify it resumes at the exact last-read chapter/position.

### 3. Reading Appearance Controls
- Open the **Appearance** popover and test switching themes (**Light / Sepia / Dark**), font family, font size, and line height / margins.
- Toggle Obsidian **Light ↔ Dark Mode** and verify the reader chrome and toolbar buttons stay legible.

### 4. Highlights, Book Notes & Reading Goals
- Select text in a chapter and create a highlight/note; verify it saves cleanly to the Book Note.
- Check **Reading Goals / Stats** UI to confirm daily reading timer and streak render cleanly without layout overlap.

### 5. Unified AI Kit & Editable Skills (Desktop)
- With a chapter open (and optionally a highlighted passage selected), click the toolbar **Sparkles** AI button:
  - Verify the shared `PureAiModal` opens with the current book/chapter context, live **Model** dropdown, and the 6 Reading Skills.
  - Click **Edit Skills**, rename or add a custom skill, save, reload Obsidian, and verify persistence (then reset/remove the test skill).
  - Run a Reading Skill (when an API key is configured) and verify formatted Markdown renders inline with working **Copy**, **Save to Book Note**, and **Open in Pure Node** (when `pure-node` is installed) buttons.

### 6. Cleanup
- Restore any modified reading appearance settings, remove temporary QA notes/skills, and report a concise **Pass / Fail / Fixed** summary.
