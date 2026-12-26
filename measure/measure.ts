// Measures the build in browsers: node measure/measure.ts [chromium|firefox ...]. It writes build/measured.json.
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { brotliCompressSync } from "node:zlib";
import { chromium, firefox } from "@playwright/test";

const root = new URL("../", import.meta.url), types: Record<string, string> = { js: "text/javascript", wasm: "application/wasm", html: "text/html" };
/** With `shared` the pages may share memory. */
const serve = (shared: boolean) => new Promise<{ url: string; close(): void }>((resolve) => {
  const server = createServer(async (q, a) => {
    const path = new URL(q.url!, "http://x").pathname;
    try {
      const body = path === "/" ? "<!doctype html><title>measure</title>" : await readFile(new URL(`.${path}`, root));
      a.writeHead(200, { "content-type": types[path === "/" ? "html" : path.split(".").at(-1)!] ?? "application/octet-stream", ...(shared && { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" }) }).end(body);
    } catch { a.writeHead(404).end(); }
  }).listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${(server.address() as any).port}/`, close: () => server.close() }));
});

const wanted = process.argv.slice(2), all: any[] = [];
for (const [name, type] of Object.entries({ chromium, firefox })) {
  if (wanted.length && !wanted.includes(name)) continue;
  for (const [shared, threads] of [[true, 1], [true, 2], [true, 4], [false, 1]] as const) {
    // A browser of its own each time, so that no memory of the one before is counted.
    const site = await serve(shared), browser = await type.launch(), page = await browser.newPage();
    await page.goto(site.url);
    const made: any = await page.evaluate((m) => new Promise((resolve) => {
      const w = new Worker("/measure/worker.js", { type: "module" }), timer = setTimeout(() => resolve({ error: "no answer in a minute" }), 60_000);
      w.onmessage = (e) => { clearTimeout(timer); resolve(e.data); }; w.onerror = (e) => { clearTimeout(timer); resolve({ error: e.message || "the worker failed" }); }; w.postMessage(m);
    }), { threads, seconds: [5, 10], singer: 3000, teacher: 6000 });
    console.log(new Date().toISOString().slice(14, 19)); all.push({ browser: name, version: browser.version(), shared, ...made });
    console.log(name, `shared=${shared} threads=${threads}`, made.error ?? JSON.stringify({ times: made.times, MiB: Object.values<number>(made.memory).map((b) => b >> 20), runs: made.runs.map((r: any) => [r.length, r.share, r.peak, r.sound]) }));
    await browser.close(); site.close();
  }
}
const sizes = Object.fromEntries(await Promise.all(["voicevox.js", "voicevox.wasm", "libvoicevox_onnxruntime.so"].map(async (n) => { const b = await readFile(new URL(`build/out/${n}`, root)); return [n, { bytes: b.length, brotli: brotliCompressSync(b).length }]; })));
console.log(sizes);
await writeFile(new URL("build/measured.json", root), JSON.stringify({ sizes, all }, null, 1));
