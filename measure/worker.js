// Sings a phrase with the build and tells how long everything took. It makes no sound that anyone hears.
const now = () => performance.now(), base = new URL("../build/out/", import.meta.url), text = (b) => new TextDecoder().decode(b);
const bytes = async (name) => { const r = await fetch(new URL(name, base)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
const digest = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);

/** A tune of half notes and quarters. The first and the last note are rests, as CORE wants. */
function score(seconds) {
  const kana = ["ら", "ど", "れ", "み", "そ", "か", "さ", "た"], keys = [60, 62, 64, 67, 64, 62, 60, 57], notes = [{ key: null, frame_length: 15, lyric: "" }];
  for (let left = Math.round(seconds * 93.75) - 30, i = 0; left > 0; i++) { const n = Math.min(left, i % 3 === 2 ? 90 : 45); notes.push({ key: keys[i % 8], frame_length: n, lyric: kana[i % 8] }); left -= n; }
  return { notes: [...notes, { key: null, frame_length: 15, lyric: "" }] };
}

self.onmessage = async ({ data: { threads, seconds, singer, teacher } }) => {
  try {
    const times = {}, t = async (name, f) => { const from = now(), made = await f(); times[name] = Math.round(now() - from); return made; };
    const files = await t("fetch", async () => ({ so: await bytes("libvoicevox_onnxruntime.so"), voice: await bytes("sample.vvm") }));
    const { default: create } = await import(new URL("voicevox.js", base));
    const said = [], core = await t("core", () => create({ noInitialRun: true, /* Each of the four models of a voice has threads of its own, and they cannot be made while this one waits. */ pthreadPoolSize: 4 * (threads - 1), locateFile: (p) => new URL(p, base).href, printErr: (...a) => said.push(a.join(" ")) }));
    const call = (name, types, args) => { const bad = core.ccall(name, "number", types, args), at = core._vv_result() >>> 0, made = core.HEAPU8.slice(at, at + core._vv_result_length()); if (bad) throw new Error(`${name}: ${text(made)} ${said.join("\n")}`); return made; };
    core.FS.writeFile("/libvoicevox_onnxruntime.so", files.so);
    await t("onnxruntime", () => call("vv_start", ["string", "number"], ["/libvoicevox_onnxruntime.so", threads]));
    core.FS.writeFile("/voice.vvm", files.voice);
    const metas = await t("voice", () => JSON.parse(text(call("vv_load", ["string"], ["/voice.vvm"]))));
    core.FS.unlink("/voice.vvm");
    const memory = { loaded: core.HEAPU8.byteLength }, runs = [];
    for (const s of seconds) for (let again = 0; again < 2; again++) {
      const song = JSON.stringify(score(s)), from = now(), query = text(call("vv_query", ["string", "number"], [song, teacher])), asked = now(), wav = call("vv_sing", ["string", "number"], [query, singer]), done = now();
      const pcm = new Int16Array(wav.buffer, 44), length = pcm.length / JSON.parse(query).outputSamplingRate, peak = pcm.reduce((m, x) => Math.max(m, Math.abs(x)), 0) / 32768;
      runs.push({ length, query: Math.round(asked - from), sing: Math.round(done - asked), share: +((done - from) / 1000 / length).toFixed(2), peak: +peak.toFixed(3), sound: await digest(wav), asked: await digest(new TextEncoder().encode(query)) });
    }
    memory.sung = core.HEAPU8.byteLength;
    self.postMessage({ threads, isolated: self.crossOriginIsolated, times, memory, metas, runs, said });
  } catch (e) { self.postMessage({ threads, isolated: self.crossOriginIsolated, error: String(e?.stack ?? e) }); }
};
