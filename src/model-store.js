// Download URL allowlist for the TinyASR English pack. The downloader
// (model-download.js) may only fetch these exact Hugging Face URLs;
// redirects stay on Hugging Face hosts, https only.
'use strict';

const TINYASR_DOWNLOAD_URLS = [
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-ru-uk.tzf.gz',
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz',
];
function isAllowedModelDownloadUrl(url) {
  return typeof url === 'string' && TINYASR_DOWNLOAD_URLS.indexOf(url) !== -1;
}
// Redirect targets HF actually uses (LFS / xet bridge). https only.
function isAllowedModelRedirectUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return false;
    return u.hostname === 'huggingface.co' ||
      u.hostname.endsWith('.huggingface.co') || u.hostname.endsWith('.hf.co');
  } catch (_) { return false; }
}

module.exports = { TINYASR_DOWNLOAD_URLS, isAllowedModelDownloadUrl, isAllowedModelRedirectUrl };
