import { App, Notice, TFile, normalizePath } from "obsidian";
import type EPUBViewerPlugin from "./main";
import { callPureAiText } from "./aiKit/pureAiCore";
import { PureAiModal, PureAiModalAction } from "./aiKit/pureAiModal";
import { PureAiSkill } from "./aiKit/pureAiTypes";

export const EPUB_AI_SKILLS: PureAiSkill[] = [
  {
    id: "summarize-chapter",
    label: "Summarize Chapter",
    prompt:
      "Provide a concise executive summary of this chapter followed by 5 bulleted key takeaways.",
  },
  {
    id: "key-concepts",
    label: "Key Concepts & Mental Models",
    prompt:
      "Extract the core concepts, mental models, and definitions introduced in this chapter as structured Markdown headings and bullets.",
  },
  {
    id: "mindmap-outline",
    label: "Build Mind Map Outline",
    prompt:
      "Convert this chapter into a clean, scannable Mind Map outline using a single # title, ## main branches (4 to 6), and concise - bullet children (2 to 7 words each).",
  },
  {
    id: "questions",
    label: "Discussion & Reflection Questions",
    prompt:
      "Generate 5 deep, thought-provoking reflection or discussion questions based on the arguments and themes in this chapter.",
  },
  {
    id: "explain-simply",
    label: "Explain Simply",
    prompt:
      "Explain the main ideas and any complex concepts in this passage/chapter in clear, accessible plain English.",
  },
  {
    id: "memorable-passages",
    label: "Extract Key Insights & Quotes",
    prompt:
      "Pull the 5 most memorable insights, quotes, or turning points from this chapter with brief context for each.",
  },
];

export interface EpubAiContext {
  bookTitle: string;
  author: string;
  chapterLabel: string;
  chapterText: string;
  selectedText: string;
  epubFilePath: string;
}

export class PureEpubAiModal extends PureAiModal {
  constructor(app: App, plugin: EPUBViewerPlugin, ctx: EpubAiContext) {
    const targetDisplay = ctx.selectedText
      ? `${ctx.bookTitle} · Selected Passage`
      : ctx.chapterLabel
      ? `${ctx.bookTitle} · ${ctx.chapterLabel}`
      : ctx.bookTitle;

    super(app, {
      title: "Pure EPUB AI",
      targetLabel: "Reading",
      targetValue: targetDisplay,
      placeholder:
        "Pick a Reading Skill above or ask anything about this chapter or highlighted passage...",
      settings: plugin.settings,
      saveSettings: async () => {
        plugin.updateSettings({
          aiModel: plugin.settings.aiModel,
          aiSkills: plugin.settings.aiSkills,
        });
      },
      defaultSkills: EPUB_AI_SKILLS,
      onRun: async (instruction) => {
        const systemPrompt = `You are a thoughtful reading companion inside Obsidian's Pure EPUB reader.
Respond in clean, well-structured Markdown (no outer code fences around the entire response).
Ground your answer directly in the provided book chapter and selected passage.`;

        const parts = [
          `Book: ${ctx.bookTitle}${ctx.author ? ` by ${ctx.author}` : ""}`,
          ctx.chapterLabel ? `Chapter: ${ctx.chapterLabel}` : "",
          ctx.selectedText ? `Highlighted Passage:\n"""\n${ctx.selectedText.slice(0, 6000)}\n"""` : "",
          `Chapter Text:\n${ctx.chapterText.slice(0, 60000)}`,
          `User Request:\n${instruction}`,
        ].filter(Boolean);

        const output = await callPureAiText(plugin.settings, systemPrompt, parts.join("\n\n"));

        const actions: PureAiModalAction[] = [
          {
            label: "Copy",
            icon: "copy",
            onClick: async (md) => {
              await navigator.clipboard.writeText(md);
              new Notice("Copied AI response to clipboard.");
            },
          },
          {
            label: "Save to Book Note",
            icon: "file-plus",
            primary: true,
            onClick: async (md, close) => {
              const safeTitle = ctx.bookTitle.replace(/[\\/:*?"<>|]/g, " ").trim() || "Book Notes";
              const parentDir = ctx.epubFilePath.includes("/")
                ? ctx.epubFilePath.slice(0, ctx.epubFilePath.lastIndexOf("/"))
                : "";
              const notePath = normalizePath(
                parentDir ? `${parentDir}/${safeTitle} Notes.md` : `${safeTitle} Notes.md`
              );
              const heading = ctx.chapterLabel ? `## ${ctx.chapterLabel}\n\n` : "";
              const block = `${heading}${md.trim()}\n`;
              let file = app.vault.getAbstractFileByPath(notePath);
              if (file instanceof TFile) {
                const existing = await app.vault.read(file);
                await app.vault.modify(file, `${existing.trimEnd()}\n\n${block}`);
              } else {
                file = await app.vault.create(notePath, `# ${safeTitle}\n\n${block}`);
              }
              new Notice(`Saved to "${safeTitle} Notes.md".`);
              close();
              if (file instanceof TFile) {
                await app.workspace.getLeaf("tab").openFile(file);
              }
            },
          },
        ];

        // Optional Pure Node integration: one-click "Open as Mind Map" if Pure Node is installed
        const pluginsApi = (
          app as unknown as {
            plugins?: { enabledPlugins?: Set<string>; getPlugin?: (id: string) => unknown };
          }
        ).plugins;
        const hasPureNode = Boolean(
          pluginsApi?.enabledPlugins?.has("pure-node") || pluginsApi?.getPlugin?.("pure-node")
        );
        if (hasPureNode) {
          actions.push({
            label: "Open in Pure Node",
            icon: "git-fork",
            onClick: async (md, close) => {
              const safeBase = `${ctx.bookTitle} - ${ctx.chapterLabel || "Map"}`
                .replace(/[\\/:*?"<>|]/g, " ")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 100);
              const parentDir = ctx.epubFilePath.includes("/")
                ? ctx.epubFilePath.slice(0, ctx.epubFilePath.lastIndexOf("/"))
                : "";
              let candidate = normalizePath(parentDir ? `${parentDir}/${safeBase}.md` : `${safeBase}.md`);
              let idx = 2;
              while (app.vault.getAbstractFileByPath(candidate)) {
                candidate = normalizePath(
                  parentDir ? `${parentDir}/${safeBase} ${idx++}.md` : `${safeBase} ${idx++}.md`
                );
              }
              const body = md.trim().startsWith("#") ? md.trim() : `# ${safeBase}\n\n${md.trim()}`;
              const file = await app.vault.create(candidate, `---\npure-node: true\n---\n${body}\n`);
              close();
              const leaf = app.workspace.getLeaf("tab");
              await leaf.setViewState({
                type: "pure-node-view",
                active: true,
                state: { file: file.path },
              });
              app.workspace.revealLeaf(leaf);
            },
          });
        }

        return { previewMarkdown: output, actions };
      },
    });
  }
}
