// Glide v0.9.3 Whisper worker: model load + transcription run HERE, off
// the renderer thread, so a heavy model (Medium fp32 on a 4GB GTX 1650)
// can never freeze the whole app. The renderer owns download (main
// process), VRAM guard, stages/elapsed/cancel UI and the stall timeout;
// Cancel = worker.terminate(), which works even mid-load/mid-transcribe.
//
// Protocol:
//   in : { type:'run', id, modelId, variant, backend:{device,dtype,label},
//          localBase (file:// URL of the model cache dir, or null),
//          wasmPaths:{mjs,wasm}, audio:ArrayBuffer (Float32 mono 16k,
//          transferred), langId, whisperLang, prompt, durationMs }
//   out: { type:'stage', id, stage:'loading'|'transcribing', pct, text }
//        { type:'done', id, chunks:[{timestamp:[s,e],text}] }
//        { type:'error', id, message }
// One job per worker instance; the renderer spawns a fresh worker per
// Generate and terminates it on cancel/timeout/done. No retry loops:
// exactly one load attempt of exactly one variant. (The only fallback is
// a single visible plain-decode retry if prompt/beam options throw.)
'use strict';
importScripts('captions-core.js');
const Caps = self.GlideCaptions;

function post(msg) { self.postMessage(msg); }

// v0.9.4 smoke probe (test/whisper-worker-smoke.js): prove, inside this
// worker, that the vendored asyncify factory instantiates and exposes
// webgpuInit, and that ORT's webgpu backend init gets past webgpuInit
// (on a GPU-less VM it then fails at adapter request — that specific
// failure is the pass signal, "webgpuInit is not a function" is not).
async function probeWebGpuBackend(job) {
  const factory = (await import('./vendor/' + Caps.ORT_WASM_MJS)).default;
  const mod = await factory({
    locateFile: () => job.wasmPaths.wasm,
    numThreads: 1,
  });
  const webgpuInitType = typeof mod.webgpuInit;
  let sessionError = null;
  try {
    const ort = await import('./vendor/ort.webgpu.bundle.min.mjs');
    ort.env.wasm.wasmPaths = job.wasmPaths;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    // Invalid model bytes on purpose: backend init (webgpuInit + adapter
    // request) runs before model parsing, so the error tells us how far
    // init got without needing a real model or a real GPU.
    await ort.InferenceSession.create(new Uint8Array([0, 1, 2, 3]),
      { executionProviders: ['webgpu'] });
  } catch (e) {
    sessionError = String((e && e.message) || e);
  }
  // CPU (wasm EP) must keep working on the same asyncify build: init
  // should succeed and only the invalid model bytes should fail.
  let cpuSessionError = null;
  try {
    const ort = await import('./vendor/ort.webgpu.bundle.min.mjs');
    await ort.InferenceSession.create(new Uint8Array([0, 1, 2, 3]),
      { executionProviders: ['wasm'] });
  } catch (e) {
    cpuSessionError = String((e && e.message) || e);
  }
  return { webgpuInitType, sessionError, cpuSessionError,
    hasGpu: !!(self.navigator && self.navigator.gpu) };
}

self.onmessage = async (ev) => {
  const job = ev.data || {};
  if (job.type === 'probe') {
    try { post({ type: 'probe-result', id: job.id, result: await probeWebGpuBackend(job) }); }
    catch (e) { post({ type: 'probe-result', id: job.id, error: String((e && e.message) || e) }); }
    return;
  }
  if (job.type !== 'run') return;
  const id = job.id;
  try {
    post({ type: 'stage', id, stage: 'loading', pct: 78,
      text: `Loading ${Caps.modelInfo(job.modelId).label} into ${job.backend.device === 'webgpu' ? 'GPU' : 'CPU'} (${job.backend.label})…` });
    const mod = await import('./vendor/transformers.web.min.js');
    const { pipeline, env } = mod;
    if (job.localBase) {
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = job.localBase;
      env.cacheDir = job.localBase;
      env.useBrowserCache = false;
      env.useFSCache = false;
    } else {
      env.allowRemoteModels = false;
      env.allowLocalModels = false;
      env.useBrowserCache = false;
      env.useFSCache = false;
    }
    if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
      // v0.9.4: wasmPaths MUST be the asyncify (JSEP) pair — the plain
      // plain (non-asyncify) wasm factory has no webgpuInit, which made
      // every GPU session die with "no available backend found".
      if (job.wasmPaths) env.backends.onnx.wasm.wasmPaths = job.wasmPaths;
      env.backends.onnx.wasm.numThreads = 1; // file://: no cross-origin isolation
      env.backends.onnx.wasm.proxy = false; // already in a worker; no ORT proxy worker
    }
    const asr = await pipeline('automatic-speech-recognition', job.modelId, {
      dtype: job.backend.dtype, device: job.backend.device,
      progress_callback: (p) => {
        if (p && p.status === 'ready') {
          post({ type: 'stage', id, stage: 'loading', pct: 84, text: 'Model ready — transcribing…' });
        }
      },
    });

    const audio = new Float32Array(job.audio);
    const plan0 = Caps.planChunks(audio);
    const plan = plan0.length ? plan0 : [{ startMs: 0, endMs: job.durationMs }];
    const allChunks = [];
    for (let ci = 0; ci < plan.length; ci++) {
      const c = plan[ci];
      const slice = audio.subarray(Math.floor(c.startMs * 16), Math.ceil(c.endMs * 16));
      post({ type: 'stage', id, stage: 'transcribing',
        pct: 85 + (ci / plan.length) * 14,
        text: `Transcribing… part ${ci + 1}/${plan.length}.${job.backend.device === 'webgpu' ? '' : ' Long clips take a while on CPU.'}` });
      const asrOpts = {
        return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5,
        num_beams: 5, do_sample: false, temperature: 0,
        no_repeat_ngram_size: 3, repetition_penalty: 1.05,
      };
      if (job.whisperLang) { asrOpts.language = job.whisperLang; asrOpts.task = 'transcribe'; }
      // Initial prompt via explicit decoder_input_ids (vendored
      // transformers.js ignores generation-config prompt_ids for Whisper):
      // <|startofprev|> prompt… <|startoftranscript|> <|lang|> <|transcribe|>
      try {
        if (asr.tokenizer && asr.tokenizer.convert_tokens_to_ids) {
          const tok = asr.tokenizer;
          const enc = tok(job.prompt, { add_special_tokens: false }).input_ids;
          const promptIds = Array.from((enc && enc.data) || enc || []).map(Number);
          const special = Array.from(tok.convert_tokens_to_ids(['<|startofprev|>', '<|startoftranscript|>'])).map(Number);
          const langTok = Array.from(job.whisperLang
            ? tok.convert_tokens_to_ids([`<|${job.langId === 'hi' ? 'hi' : 'en'}|>`, '<|transcribe|>'])
            : tok.convert_tokens_to_ids(['<|transcribe|>'])).map(Number);
          const ids = [special[0], ...promptIds, special[1], ...langTok]
            .filter((x) => Number.isFinite(x));
          if (ids.length > 3) asrOpts.decoder_input_ids = ids;
        }
      } catch (_) { /* prompt is best-effort; decoding still runs */ }
      let out;
      try { out = await asr(slice, asrOpts); }
      catch (e) {
        // Single VISIBLE fallback: prompt/beam options must never kill
        // captions. Not a loop — plain decode runs once, then errors out.
        // v0.16.3: word-timestamp decode can throw on some models —
          // fall back once to segment timestamps rather than failing.
        post({ type: 'stage', id, stage: 'transcribing',
          pct: 85 + (ci / plan.length) * 14,
          text: `Prompt/beam decode failed (${e.message}) — retrying this part once with plain decoding…` });
        const plain = { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 }; // segment-level fallback only
        if (job.whisperLang) { plain.language = job.whisperLang; plain.task = 'transcribe'; }
        out = await asr(slice, plain);
      }
      const chunks = (out && out.chunks && out.chunks.length)
        ? out.chunks
        : [{ timestamp: [0, (c.endMs - c.startMs) / 1000], text: Caps.stripPromptText((out && out.text) || '', job.prompt) }];
      chunks.forEach((ch) => {
        if (Array.isArray(ch.timestamp)) {
          allChunks.push({ timestamp: [
            (ch.timestamp[0] || 0) + c.startMs / 1000,
            ch.timestamp[1] == null ? null : ch.timestamp[1] + c.startMs / 1000,
          ], text: Caps.stripPromptText(ch.text, job.prompt) });
        }
      });
    }
    post({ type: 'done', id, chunks: allChunks });
  } catch (e) {
    post({ type: 'error', id, message: String((e && e.message) || e) });
  }
};
