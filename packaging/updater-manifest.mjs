// Writes release/latest.json: what the in-app updater reads to find a new
// version, with each package's download URL and its signature (the .sig files
// `tauri build` writes when TAURI_SIGNING_PRIVATE_KEY is set).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const bundle = process.argv[2] ?? "src-tauri/target/release/bundle";
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const repo = process.env.GITHUB_REPOSITORY ?? "crqzyexprees/OFFshore";
const download = (file) => `https://github.com/${repo}/releases/download/v${version}/${basename(file)}`;

// Updater target names: the AppImage is the plain `linux-x86_64`.
const kinds = [
  ["appimage", ".AppImage", "linux-x86_64"],
  ["deb", ".deb", "linux-x86_64-deb"],
  ["rpm", ".rpm", "linux-x86_64-rpm"],
];
const platforms = {};
for (const [dir, suffix, target] of kinds) {
  const file = readdirSync(join(bundle, dir)).find((f) => f.endsWith(suffix));
  if (!file) throw new Error(`no ${suffix} in ${bundle}/${dir}`);
  const signature = readFileSync(join(bundle, dir, `${file}.sig`), "utf8").trim();
  platforms[target] = { signature, url: download(file) };
}

const manifest = {
  version,
  notes: `See https://github.com/${repo}/releases/tag/v${version}`,
  pub_date: new Date().toISOString(),
  platforms,
};
writeFileSync("release/latest.json", JSON.stringify(manifest, null, 2) + "\n");
console.log(`release/latest.json: ${version} (${Object.keys(platforms).join(", ")})`);
