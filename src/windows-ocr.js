// Privacy Shield OCR: Windows built-in OCR (Windows.Media.Ocr) via
// PowerShell WinRT. Zero download, fully offline, uses the user's
// installed OCR language. Renderer sends one PNG frame (data URL);
// main writes it to a temp file, OCRs, deletes it, returns lines.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PS_SCRIPT = `
param([string]$ImagePath, [string]$OutPath)
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null
function Await($Op, $Type) {
  $m = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
  $task = $m.MakeGenericMethod($Type).Invoke($null, @($Op))
  $task.Wait(-1) | Out-Null
  return $task.Result
}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en')) }
if (-not $engine) { throw 'Windows OCR language pack not installed. Settings > Time & language > Language > add English OCR.' }
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$lines = @()
foreach ($line in $result.Lines) {
  $words = @($line.Words)
  if ($words.Count -eq 0) { continue }
  $minX = ($words | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
  $minY = ($words | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
  $maxX = ($words | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
  $maxY = ($words | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
  $lines += [pscustomobject]@{ text = $line.Text; x = $minX; y = $minY; w = ($maxX - $minX); h = ($maxY - $minY) }
}
$json = [pscustomobject]@{ width = $bitmap.PixelWidth; height = $bitmap.PixelHeight; lines = @($lines) } | ConvertTo-Json -Depth 4 -Compress
# Write JSON to a file, not stdout: PowerShell 5.1 stdout encoding /
# host warnings can corrupt stdout and made JSON.parse fail with
# 'unreadable output' on real Windows. UTF8 no BOM.
[System.IO.File]::WriteAllText($OutPath, $json, (New-Object System.Text.UTF8Encoding $false))
`;

let seq = 0;
function ocrPngDataUrl(dataUrl) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      return resolve({ ok: false, error: 'Privacy Shield OCR uses Windows built-in OCR and needs Windows.' });
    }
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m || m[1].length > 12 * 1024 * 1024) return resolve({ ok: false, error: 'Invalid frame image.' });
    const id = `${process.pid}-${Date.now()}-${++seq}`;
    const img = path.join(os.tmpdir(), `glide-privacy-${id}.png`);
    const script = path.join(os.tmpdir(), `glide-privacy-${id}.ps1`);
    const outFile = path.join(os.tmpdir(), `glide-privacy-${id}.json`);
    const cleanup = () => { for (const f of [img, script, outFile]) { try { fs.unlinkSync(f); } catch (_) {} } };
    try {
      fs.writeFileSync(img, Buffer.from(m[1], 'base64'));
      fs.writeFileSync(script, '\ufeff' + PS_SCRIPT, 'utf8'); // BOM: PS 5.1 reads .ps1 as ANSI without it
    } catch (e) { cleanup(); return resolve({ ok: false, error: e.message }); }
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ImagePath', img, '-OutPath', outFile],
      { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch (_) {} }, 30000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); cleanup(); resolve({ ok: false, error: e.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      // Prefer the JSON file; fall back to extracting a JSON object
      // from stdout (older script / partial writes). Strip BOM/NULs
      // that PS 5.1 UTF-16 redirection can inject.
      let raw = '';
      try { raw = fs.readFileSync(outFile, 'utf8'); } catch (_) {}
      if (!raw.trim()) raw = out;
      const parsed = parseOcrJson(raw);
      if (parsed) {
        const lines = Array.isArray(parsed.lines) ? parsed.lines : (parsed.lines ? [parsed.lines] : []);
        cleanup();
        return resolve({ ok: true, width: parsed.width, height: parsed.height, lines });
      }
      cleanup();
      const detail = (err || raw || '').replace(/\u0000/g, '').trim().slice(0, 300);
      resolve({ ok: false, error: 'Windows OCR failed' + (code ? ` (exit ${code})` : '') +
        (detail ? ': ' + detail : ' — no output. Check English OCR is installed: Settings > Time & language > Language.') });
    });
  });
}
function parseOcrJson(raw) {
  const text = String(raw || '').replace(/^\ufeff/, '').replace(/\u0000/g, '').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch (_) {}
  const start = text.indexOf('{'); const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch (_) {}
  }
  // Last JSON-looking line (host warnings before/after).
  for (const line of text.split(/\r?\n/).reverse()) {
    const t = line.trim();
    if (t.startsWith('{') && t.endsWith('}')) { try { return JSON.parse(t); } catch (_) {} }
  }
  return null;
}
module.exports = { ocrPngDataUrl, PS_SCRIPT, parseOcrJson };
