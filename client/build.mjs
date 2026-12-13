import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import * as esbuild from "esbuild-wasm";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, "dist");
const PUBLIC_DIR = path.join(ROOT, "public");
const WATCH = process.argv.includes("--watch");

async function buildCss() {
  await fs.mkdir(DIST, { recursive: true });
  const args = [
    path.join(ROOT, "node_modules/tailwindcss/lib/cli.js"),
    "-c",
    path.join(ROOT, "tailwind.config.js"),
    "-i",
    path.join(ROOT, "src/index.css"),
    "-o",
    path.join(DIST, "app.css"),
    "--minify"
  ];
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Tailwind CSS build failed with code ${code}`));
    });
    child.on("error", reject);
  });
}

async function copyHtml() {
  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>WorkDeck</title>
    <link id="app-favicon" rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="stylesheet" href="/app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/app.js"></script>
  </body>
</html>
`;
  await fs.writeFile(path.join(DIST, "index.html"), html, "utf8");
}

async function copyStaticAssets() {
  for (const filename of ["favicon.svg", "favicon-unread.svg"]) {
    await fs.copyFile(path.join(PUBLIC_DIR, filename), path.join(DIST, filename));
  }
}

async function main() {
  await fs.mkdir(DIST, { recursive: true });
  await copyHtml();
  await copyStaticAssets();
  await buildCss();

  const buildOptions = {
    entryPoints: [path.join(ROOT, "src/main.tsx")],
    bundle: true,
    format: "esm",
    jsx: "automatic",
    target: ["es2022"],
    outfile: path.join(DIST, "app.js"),
    minify: !WATCH,
    sourcemap: WATCH,
    define: {
      "process.env.NODE_ENV": JSON.stringify(WATCH ? "development" : "production")
    }
  };

  if (WATCH) {
    const ctx = await esbuild.context(buildOptions);
    await ctx.watch();
    console.log("Watching client build...");
  } else {
    await esbuild.build(buildOptions);
    console.log("Built client/dist (app.js, app.css, index.html)");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
