// Glide TinyASR worker (preview): Telegram TinyASR single-thread WASM
// runs here, off the renderer thread. No SharedArrayBuffer/COOP-COEP
// needed. Renderer owns pack download (main process), stages/elapsed/
// cancel UI and the stall timeout; Cancel = worker.terminate().
//
// Protocol:
//   in : { type:'run', id, lang:'en', wasmUrl, packUrl, vadUrl
//          (file:// URLs of the cached .gz pack + VAD), audio:ArrayBuffer
//          (Float32 mono 16k, transferred), durationMs }
//   out: { type:'stage', id, stage:'loading'|'transcribing', pct, text }
//        { type:'done', id, chunks:[{timestamp:[s,e],text}] } word-level
//        { type:'error', id, message }
// One job per worker instance; exactly one load attempt, no retries.
'use strict';

function post(msg) { self.postMessage(msg); }

async function gunzip(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function fetchGunzipped(url, what) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not read cached TinyASR ${what} (HTTP ${res.status}) — delete the pack in the Captions panel and Generate to download it again`);
  return gunzip(await res.arrayBuffer());
}

self.onmessage = async (ev) => {
  const job = ev.data || {};
  if (job.type !== 'run') return;
  const id = job.id;
  const lang = 'en';
  const label = 'English';
  try {
    post({ type: 'stage', id, stage: 'loading', pct: 78,
      text: `Loading TinyASR ${label} pack on CPU…` });
    const wasmRes = await fetch(job.wasmUrl);
    if (!wasmRes.ok) throw new Error(`could not load TinyASR engine (HTTP ${wasmRes.status})`);
    const wasm = await wasmRes.arrayBuffer();
    const x = (await WebAssembly.instantiate(wasm, {
      env: { now: () => performance.now() / 1000 },
    })).instance.exports;
    const mem = () => new Uint8Array(x.memory.buffer);
    const str = (p) => {
      const m = mem(); let e = p;
      while (m[e]) e++;
      return new TextDecoder().decode(m.slice(p, e));
    };
    const put = (bytes) => {
      const p = x.tinyasr_alloc(bytes.length);
      mem().set(bytes, p);
      return [p, bytes.length];
    };
    const [pack, vad] = await Promise.all([
      fetchGunzipped(job.packUrl, label + ' pack'),
      fetchGunzipped(job.vadUrl, 'voice detector'),
    ]);
    const a = put(pack), v = put(vad), err = x.tinyasr_alloc(512);
    const model = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 512);
    if (!model) throw new Error('TinyASR pack failed to load: ' + (str(err) || 'unknown error') +
      ' — delete the pack in the Captions panel and Generate to download it again');
    const langPtr = put(new TextEncoder().encode(lang + '\0'));
    // Beam 4 = upstream full-context default (beam 1 was greedy and
    // misheard more; beam 8 measured no better, ~20% slower).
    const session = x.tinyasr_file_new(model, langPtr[0], 4, err, 512);
    if (!session) throw new Error('TinyASR session failed: ' + (str(err) || 'unknown error'));
    // Context biasing: boost custom-vocabulary names/terms (title slot
    // is highest priority). Score 2.0 (library default 1.5).
    if (job.context && x.tinyasr_file_set_context) {
      const ctx = put(new TextEncoder().encode(String(job.context).slice(0, 600) + '\0'));
      x.tinyasr_file_set_context(session, ctx[0], 0, 0, 2.0);
    }

    const audio = new Float32Array(job.audio);
    const words = [];
    const drain = () => {
      for (let r; (r = x.tinyasr_file_next(session));) {
        const batch = JSON.parse(str(r));
        if (Array.isArray(batch)) words.push(...batch);
      }
    };
    post({ type: 'stage', id, stage: 'transcribing', pct: 82,
      text: `Transcribing with TinyASR ${label} on CPU…` });
    const CHUNK = 80000; // 5s of 16kHz audio per push
    for (let off = 0; off < audio.length; off += CHUNK) {
      const slice = audio.subarray(off, Math.min(off + CHUNK, audio.length));
      const p = x.tinyasr_alloc(slice.length * 4);
      new Float32Array(x.memory.buffer, p, slice.length).set(slice);
      x.tinyasr_file_push(session, p, slice.length);
      x.tinyasr_dealloc(p, slice.length * 4);
      drain();
      const done = Math.min(1, (off + slice.length) / audio.length);
      post({ type: 'stage', id, stage: 'transcribing', pct: 82 + done * 17,
        text: `Transcribing with TinyASR ${label} on CPU… ${Math.round(done * 100)}%` });
    }
    x.tinyasr_file_finish(session);
    drain();
    x.tinyasr_file_free(session);
    // Word timestamps (seconds) -> the chunk shape captions-core groups
    // into caption lines.
    const chunks = words
      .filter((w) => w && typeof w.text === 'string' && w.text.trim() &&
        Number.isFinite(w.start) && Number.isFinite(w.end))
      .map((w) => ({ timestamp: [w.start, Math.max(w.end, w.start)], text: w.text.trim() }));
    post({ type: 'done', id, chunks });
  } catch (e) {
    post({ type: 'error', id, message: String((e && e.message) || e) });
  }
};
