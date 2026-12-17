// Builds dist-standalone/index.html: the whole game — code, styles and artwork —
// in one file that runs from disk with no server. Generated; never edit by hand.
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const outDir = fileURLToPath(new URL("../dist-standalone/", import.meta.url));

await build({
  configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
  logLevel: "warn",
  build: {
    outDir,
    emptyOutDir: true,
    copyPublicDir: false, // HD phone crops are hosted; the atlas remains available offline.
    assetsInlineLimit: Number.MAX_SAFE_INTEGER, // artwork becomes data URIs
    cssCodeSplit: false,
    modulePreload: false,
  },
});

const read = (file) => readFile(outDir + file, "utf8");
let html = await read("index.html");
const inlined = [];

const styles = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)];
for (const [tag] of styles) {
  const href = tag.match(/\bhref="\.\/([^"]+)"/)?.[1];
  if (!href) throw new Error("Unexpected stylesheet tag: " + tag);
  const css = await read(href);
  html = html.replace(tag, () => "<style>" + css + "</style>");
  inlined.push(href);
}

const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="\.\/([^"]+)"[^>]*><\/script>/g)];
for (const [tag, src] of scripts) {
  const js = (await read(src)).replaceAll("</script", "<\\/script");
  html = html.replace(tag, () => '<script type="module">' + js + "</script>");
  inlined.push(src);
}

if (!styles.length || !scripts.length) throw new Error("Nothing was inlined; the build output changed shape");
if (/(?:src|href)="\.\/assets\//.test(html) || /url\(["']?\.{0,2}\/?assets\//.test(html))
  throw new Error("The standalone file still references external assets");

await writeFile(outDir + "index.html", html);
await rm(outDir + "assets", { recursive: true, force: true });
const left = await readdir(outDir);
if (left.length !== 1) throw new Error("Standalone output should be one file, found: " + left.join(", "));
console.log(
  `dist-standalone/index.html  ${(Buffer.byteLength(html) / 1024).toFixed(0)} kB (inlined ${inlined.length} files)`,
);
