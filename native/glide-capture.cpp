// Glide native capture helper (Windows).
// DXGI Desktop Duplication: the desktop image does NOT contain the cursor
// (cursor shape/position are reported separately), so frames are cursor-free
// and Glide can redraw its smoothed cursor without doubling.
// Usage: glide-capture.exe <output.mp4> [fps] [outputIndex]
// Stdin: "stop\n" finishes; "pause\n"/"resume\n" freeze frame writing
// (sample timestamps are frame-count based, so paused time is excluded).
// "exclude x y w h\n" freezes that rect from the current clean frame
// (overlay-pill fallback if WDA_EXCLUDEFROMCAPTURE is unverified).
// Stdout: JSON lines {"event":"ready",...} / {"event":"done",...} / {"event":"error",...}
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

template <typename T> struct ComPtr {
  T* p = nullptr;
  ~ComPtr() { if (p) p->Release(); }
  T** addr() { return &p; }
  T* get() const { return p; }
  T* operator->() const { return p; }
  explicit operator bool() const { return p != nullptr; }
};

static std::atomic<bool> g_stop{false};
static std::atomic<bool> g_paused{false};
static std::atomic<int> g_excludeX{-1}, g_excludeY{0}, g_excludeW{0}, g_excludeH{0};
static std::atomic<bool> g_excludePending{false};

static void emitError(const char* stage, HRESULT hr) {
  printf("{\"event\":\"error\",\"stage\":\"%s\",\"hr\":\"0x%08lx\"}\n", stage, (unsigned long)hr);
  fflush(stdout);
  fprintf(stderr, "glide-capture error at %s hr=0x%08lx\n", stage, (unsigned long)hr);
}

// BGRA (top-down) -> NV12 (BT.601 limited range), integer math.
static void bgraToNv12(const uint8_t* bgra, int stride, int w, int h, uint8_t* nv12) {
  uint8_t* yPlane = nv12;
  uint8_t* uvPlane = nv12 + (size_t)w * h;
  for (int y = 0; y < h; y++) {
    const uint8_t* row = bgra + (size_t)y * stride;
    uint8_t* yRow = yPlane + (size_t)y * w;
    for (int x = 0; x < w; x++) {
      int b = row[x * 4 + 0], g = row[x * 4 + 1], r = row[x * 4 + 2];
      yRow[x] = (uint8_t)(((66 * r + 129 * g + 25 * b + 128) >> 8) + 16);
    }
    if ((y & 1) == 0 && y + 1 < h) {
      const uint8_t* row2 = bgra + (size_t)(y + 1) * stride;
      uint8_t* uvRow = uvPlane + (size_t)(y / 2) * w;
      for (int x = 0; x < w; x += 2) {
        int b = (row[x*4] + row[x*4+4] + row2[x*4] + row2[x*4+4]) >> 2;
        int g = (row[x*4+1] + row[x*4+5] + row2[x*4+1] + row2[x*4+5]) >> 2;
        int r = (row[x*4+2] + row[x*4+6] + row2[x*4+2] + row2[x*4+6]) >> 2;
        uvRow[x]     = (uint8_t)(((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128);
        uvRow[x + 1] = (uint8_t)(((112 * r - 94 * g - 18 * b + 128) >> 8) + 128);
      }
    }
  }
}

int main(int argc, char** argv) {
  if (argc < 2) { fprintf(stderr, "usage: glide-capture.exe <output.mp4> [fps] [outputIndex]\n"); return 2; }
  const char* outPath = argv[1];
  int fps = argc > 2 ? atoi(argv[2]) : 30;
  if (fps < 10 || fps > 60) fps = 30;
  UINT outputIndex = argc > 3 ? (UINT)atoi(argv[3]) : 0;

  std::thread stdinThread([] {
    std::string line;
    int c;
    while ((c = getchar()) != EOF) {
      if (c == '\n') {
        if (line.rfind("stop", 0) == 0) break;
        if (line.rfind("pause", 0) == 0) g_paused = true;
        else if (line.rfind("resume", 0) == 0) g_paused = false;
        else if (line.rfind("exclude ", 0) == 0) {
          int x = 0, y = 0, w = 0, h = 0;
          if (sscanf(line.c_str(), "exclude %d %d %d %d", &x, &y, &w, &h) == 4 && w > 0 && h > 0) {
            g_excludeX = x; g_excludeY = y; g_excludeW = w; g_excludeH = h;
            g_excludePending = true;
          }
        }
        line.clear();
      }
      else line.push_back((char)c);
    }
    g_stop = true;
  });
  stdinThread.detach();

  HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (FAILED(hr)) { emitError("CoInitializeEx", hr); return 2; }
  hr = MFStartup(MF_VERSION);
  if (FAILED(hr)) { emitError("MFStartup", hr); return 2; }

  ComPtr<ID3D11Device> device;
  ComPtr<ID3D11DeviceContext> context;
  D3D_FEATURE_LEVEL levels[] = { D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1 };
  hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
      D3D11_CREATE_DEVICE_BGRA_SUPPORT, levels, 3, D3D11_SDK_VERSION,
      device.addr(), nullptr, context.addr());
  if (FAILED(hr)) { emitError("D3D11CreateDevice", hr); return 2; }

  ComPtr<IDXGIDevice> dxgiDevice;
  hr = device->QueryInterface(__uuidof(IDXGIDevice), (void**)dxgiDevice.addr());
  if (FAILED(hr)) { emitError("IDXGIDevice", hr); return 2; }
  ComPtr<IDXGIAdapter> adapter;
  hr = dxgiDevice->GetAdapter(adapter.addr());
  if (FAILED(hr)) { emitError("GetAdapter", hr); return 2; }
  ComPtr<IDXGIOutput> output;
  hr = adapter->EnumOutputs(outputIndex, output.addr());
  if (FAILED(hr)) { emitError("EnumOutputs", hr); return 2; }
  ComPtr<IDXGIOutput1> output1;
  hr = output->QueryInterface(__uuidof(IDXGIOutput1), (void**)output1.addr());
  if (FAILED(hr)) { emitError("IDXGIOutput1", hr); return 2; }

  ComPtr<IDXGIOutputDuplication> dup;
  hr = output1->DuplicateOutput(device.get(), dup.addr());
  if (FAILED(hr)) { emitError("DuplicateOutput", hr); return 2; }
  DXGI_OUTDUPL_DESC dupDesc{};
  dup->GetDesc(&dupDesc);
  int width = (int)dupDesc.ModeDesc.Width;
  int height = (int)dupDesc.ModeDesc.Height;
  if (width <= 0 || height <= 0) { emitError("ModeDesc", E_FAIL); return 2; }
  if (width & 1) width--;
  if (height & 1) height--;

  // Staging texture for CPU readback.
  D3D11_TEXTURE2D_DESC stagingDesc{};
  stagingDesc.Width = dupDesc.ModeDesc.Width;
  stagingDesc.Height = dupDesc.ModeDesc.Height;
  stagingDesc.MipLevels = 1;
  stagingDesc.ArraySize = 1;
  stagingDesc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
  stagingDesc.SampleDesc.Count = 1;
  stagingDesc.Usage = D3D11_USAGE_STAGING;
  stagingDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
  ComPtr<ID3D11Texture2D> staging;
  hr = device->CreateTexture2D(&stagingDesc, nullptr, staging.addr());
  if (FAILED(hr)) { emitError("CreateTexture2D staging", hr); return 2; }

  // Media Foundation sink writer: H.264 MP4, NV12 input.
  int outW = width, outH = height;
  ComPtr<IMFSinkWriter> writer;
  {
    std::wstring wpath;
    int n = MultiByteToWideChar(CP_UTF8, 0, outPath, -1, nullptr, 0);
    wpath.resize(n);
    MultiByteToWideChar(CP_UTF8, 0, outPath, -1, wpath.data(), n);
    hr = MFCreateSinkWriterFromURL(wpath.c_str(), nullptr, nullptr, writer.addr());
    if (FAILED(hr)) { emitError("MFCreateSinkWriterFromURL", hr); return 2; }
  }
  DWORD streamIndex = 0;
  {
    ComPtr<IMFMediaType> outType;
    MFCreateMediaType(outType.addr());
    outType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    outType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
    outType->SetUINT32(MF_MT_AVG_BITRATE, 14000000);
    outType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    MFSetAttributeSize(outType.get(), MF_MT_FRAME_SIZE, outW, outH);
    MFSetAttributeRatio(outType.get(), MF_MT_FRAME_RATE, fps, 1);
    MFSetAttributeRatio(outType.get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    hr = writer->AddStream(outType.get(), &streamIndex);
    if (FAILED(hr)) { emitError("AddStream", hr); return 2; }
    ComPtr<IMFMediaType> inType;
    MFCreateMediaType(inType.addr());
    inType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    inType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
    inType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    MFSetAttributeSize(inType.get(), MF_MT_FRAME_SIZE, outW, outH);
    MFSetAttributeRatio(inType.get(), MF_MT_FRAME_RATE, fps, 1);
    MFSetAttributeRatio(inType.get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    hr = writer->SetInputMediaType(streamIndex, inType.get(), nullptr);
    if (FAILED(hr)) { emitError("SetInputMediaType", hr); return 2; }
    hr = writer->BeginWriting();
    if (FAILED(hr)) { emitError("BeginWriting", hr); return 2; }
  }

  std::vector<uint8_t> lastBgra((size_t)dupDesc.ModeDesc.Width * dupDesc.ModeDesc.Height * 4, 0);
  std::vector<uint8_t> frozenRect; // clean pixels under the overlay pill
  int frozenX = -1, frozenY = 0, frozenW = 0, frozenH = 0;
  std::vector<uint8_t> nv12((size_t)outW * outH * 3 / 2);
  bool haveFrame = false, nv12Dirty = true;

  auto acquire = [&](UINT timeoutMs) -> HRESULT {
    ComPtr<IDXGIResource> resource;
    DXGI_OUTDUPL_FRAME_INFO info{};
    HRESULT ahr = dup->AcquireNextFrame(timeoutMs, &info, resource.addr());
    if (ahr == DXGI_ERROR_WAIT_TIMEOUT) return ahr;
    if (FAILED(ahr)) return ahr;
    ComPtr<ID3D11Texture2D> tex;
    ahr = resource->QueryInterface(__uuidof(ID3D11Texture2D), (void**)tex.addr());
    if (SUCCEEDED(ahr)) {
      context->CopyResource(staging.get(), tex.get());
      D3D11_MAPPED_SUBRESOURCE mapped{};
      ahr = context->Map(staging.get(), 0, D3D11_MAP_READ, 0, &mapped);
      if (SUCCEEDED(ahr)) {
        size_t rowBytes = (size_t)dupDesc.ModeDesc.Width * 4;
        for (UINT y = 0; y < dupDesc.ModeDesc.Height; y++)
          memcpy(lastBgra.data() + (size_t)y * rowBytes,
                 (uint8_t*)mapped.pData + (size_t)y * mapped.RowPitch, rowBytes);
        context->Unmap(staging.get(), 0);
        haveFrame = true;
        // Overlay exclude-rect: snapshot clean pixels once (command is
        // sent before the pill is shown), then paste them over every
        // later frame so the pill can never appear in native capture.
        if (g_excludePending.exchange(false) && g_excludeX >= 0) {
          int fw = (int)dupDesc.ModeDesc.Width, fh = (int)dupDesc.ModeDesc.Height;
          frozenX = std::max(0, std::min(g_excludeX.load(), fw - 1));
          frozenY = std::max(0, std::min(g_excludeY.load(), fh - 1));
          frozenW = std::max(0, std::min(g_excludeW.load(), fw - frozenX));
          frozenH = std::max(0, std::min(g_excludeH.load(), fh - frozenY));
          frozenRect.assign((size_t)frozenW * frozenH * 4, 0);
          for (int yy = 0; yy < frozenH; yy++)
            memcpy(frozenRect.data() + (size_t)yy * frozenW * 4,
                   lastBgra.data() + ((size_t)(frozenY + yy) * fw + frozenX) * 4,
                   (size_t)frozenW * 4);
        } else if (frozenX >= 0 && frozenW > 0 && frozenH > 0) {
          int fw = (int)dupDesc.ModeDesc.Width;
          for (int yy = 0; yy < frozenH; yy++)
            memcpy(lastBgra.data() + ((size_t)(frozenY + yy) * fw + frozenX) * 4,
                   frozenRect.data() + (size_t)yy * frozenW * 4,
                   (size_t)frozenW * 4);
        }
        nv12Dirty = true;
      }
    }
    dup->ReleaseFrame();
    return ahr;
  };

  // Wait briefly for a first frame so "ready" means capture truly works.
  for (int i = 0; i < 30 && !haveFrame && !g_stop; i++) {
    HRESULT ahr = acquire(100);
    if (FAILED(ahr) && ahr != DXGI_ERROR_WAIT_TIMEOUT) { emitError("AcquireNextFrame first", ahr); return 2; }
  }
  printf("{\"event\":\"ready\",\"width\":%d,\"height\":%d,\"fps\":%d,\"haveFrame\":%s}\n",
         outW, outH, fps, haveFrame ? "true" : "false");
  fflush(stdout);

  using clock = std::chrono::steady_clock;
  auto start = clock::now();
  long long frames = 0;
  const long long frameDur100ns = 10000000LL / fps;
  auto nextTick = start;
  int accessLostRetries = 0;

  while (!g_stop) {
    if (g_paused) { // paused: write no frames, keep duplication alive
      Sleep(50);
      nextTick = clock::now();
      continue;
    }
    nextTick += std::chrono::nanoseconds(1000000000LL / fps);
    HRESULT ahr = acquire(0);
    if (ahr == DXGI_ERROR_ACCESS_LOST && accessLostRetries < 5) {
      accessLostRetries++;
      if (dup.p) { dup.p->Release(); dup.p = nullptr; }
      Sleep(200);
      HRESULT rhr = output1->DuplicateOutput(device.get(), dup.addr());
      if (FAILED(rhr)) { emitError("DuplicateOutput reinit", rhr); break; }
    } else if (FAILED(ahr) && ahr != DXGI_ERROR_WAIT_TIMEOUT) {
      emitError("AcquireNextFrame", ahr);
      break;
    }
    if (nv12Dirty) {
      bgraToNv12(lastBgra.data(), (int)dupDesc.ModeDesc.Width * 4, outW, outH, nv12.data());
      nv12Dirty = false;
    }
    ComPtr<IMFMediaBuffer> buffer;
    hr = MFCreateMemoryBuffer((DWORD)nv12.size(), buffer.addr());
    if (FAILED(hr)) { emitError("MFCreateMemoryBuffer", hr); break; }
    BYTE* dst = nullptr;
    buffer->Lock(&dst, nullptr, nullptr);
    memcpy(dst, nv12.data(), nv12.size());
    buffer->Unlock();
    buffer->SetCurrentLength((DWORD)nv12.size());
    ComPtr<IMFSample> sample;
    MFCreateSample(sample.addr());
    sample->AddBuffer(buffer.get());
    sample->SetSampleTime(frames * frameDur100ns);
    sample->SetSampleDuration(frameDur100ns);
    hr = writer->WriteSample(streamIndex, sample.get());
    if (FAILED(hr)) { emitError("WriteSample", hr); break; }
    frames++;
    auto now = clock::now();
    if (nextTick > now) std::this_thread::sleep_until(nextTick);
    else nextTick = now; // fell behind: resync rather than burst
    if (frames > (long long)fps * 60 * 30) break; // 30 min safety cap
  }

  long long durationMs = frames * 1000 / fps;
  hr = writer->Finalize();
  if (FAILED(hr)) { emitError("Finalize", hr); return 2; }
  printf("{\"event\":\"done\",\"frames\":%lld,\"durationMs\":%lld,\"width\":%d,\"height\":%d}\n",
         frames, durationMs, outW, outH);
  fflush(stdout);
  MFShutdown();
  CoUninitialize();
  return 0;
}
