import fs from "fs";
import path from "path";

const vaultPath = process.argv[2];
if (!vaultPath) {
  console.error("Usage: npm run deploy -- \"/path/to/YourVault\"");
  process.exit(1);
}

const pluginDir = path.join(vaultPath, ".obsidian", "plugins", "pure-epub");
fs.mkdirSync(pluginDir, { recursive: true });

for (const file of ["main.js", "manifest.json", "styles.css"]) {
  if (!fs.existsSync(file)) {
    console.error(`Missing ${file}. Run "npm run build" first.`);
    process.exit(1);
  }
  fs.copyFileSync(file, path.join(pluginDir, file));
}

console.log(`Deployed Pure EPUB to: ${pluginDir}`);
console.log("Next: Reload Obsidian (or click the reload icon in Settings -> Community plugins) and enable Pure EPUB.");
