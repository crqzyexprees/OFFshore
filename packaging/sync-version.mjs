// package.json holds the version. Tauri reads it directly (tauri.conf.json
// points at it); this copies it into the Rust crate so `npm version` keeps
// all three in step. Run by the "version" npm script.
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const set = (path, pattern) => {
  const text = readFileSync(path, "utf8");
  if (!pattern.test(text)) throw new Error(`No crate version found in ${path}`);
  writeFileSync(path, text.replace(pattern, `$1${version}"`));
};
set("src-tauri/Cargo.toml", /^(\[package\][^[]*?\nversion = ")[^"]*"/m);
set("src-tauri/Cargo.lock", /(\nname = "splitlens"\nversion = ")[^"]*"/);
console.log(`Version ${version}`);
