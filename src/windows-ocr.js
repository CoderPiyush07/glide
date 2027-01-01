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
param([string]$ImagePath)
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
[pscustomobject]@{ width = $bitmap.PixelWidth; height = $bitmap.PixelHeight; lines = $lines } | ConvertTo-Json -Depth 4 -Compress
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
    const cleanup = () => { try { fs.unlinkSync(img); } catch (_) {} try { fs.unlinkSync(script); } catch (_) {} };
    try {
      fs.writeFileSync(img, Buffer.from(m[1], 'base64'));
      fs.writeFileSync(script, PS_SCRIPT);
    } catch (e) { cleanup(); return resolve({ ok: false, error: e.message }); }
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ImagePath', img],
      { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch (_) {} }, 30000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); cleanup(); resolve({ ok: false, error: e.message }); });
    child.on('close', (code) => {
      clearTimeout(timer); cleanup();
      if (code !== 0) return resolve({ ok: false, error: (err || out || 'Windows OCR failed').trim().slice(0, 400) });
      try {
        const parsed = JSON.parse(out.trim().split(/\r?\n/).pop());
        const lines = Array.isArray(parsed.lines) ? parsed.lines : (parsed.lines ? [parsed.lines] : []);
        resolve({ ok: true, width: parsed.width, height: parsed.height, lines });
      } catch (e) { resolve({ ok: false, error: 'Windows OCR returned unreadable output.' }); }
    });
  });
}
module.exports = { ocrPngDataUrl, PS_SCRIPT };
