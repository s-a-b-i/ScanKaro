// ScanKaro's page finder: where the page, card, passport or receipt is in a camera frame or a
// photo. One engine for every scan mode.
//
// How it works
//  1. A trained corner model (DocAligner, Apache-2.0) says roughly where the document is. Live,
//     the small "point" model (0.22 GFLOPs, ~30-40 ms on a 2022 budget phone) runs on its own
//     thread, so the camera thread never waits for it; the bigger heatmap model (more exact,
//     ~0.4 s on the same phone) is used for still photos.
//  2. The model's corners are snapped onto the real edges in the image (an edge search that
//     accepts a light page on a dark table as well as a dark passport on a light one), then
//     each side is fitted as a straight line through sub-pixel edge points on the full-size
//     luma plane.
//  3. Without a model answer (model still loading, or it does not see a document), a classical
//     search runs: straight lines (Hough) and bright / dark regions are combined into
//     candidate quadrilaterals and scored on the strength, consistency and sharpness of the
//     brightness step along their four sides. No blank margin inside the edge is required, so
//     cards and receipts printed to the edge count too.
//
// Pure C++17 plus the ONNX Runtime C++ API (onnxruntime_cxx_api.h). The classical building
// blocks (blur, gradients, Canny-style edges, Hough lines, hulls, full-resolution line fit)
// are in PageDetectorCore.hpp.
#pragma once

#include "PageDetectorCore.hpp"

#include <onnxruntime_cxx_api.h>

#include <array>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>

namespace pagefinder {

using pagedetector::Gradients;
using pagedetector::jsRound;
using pagedetector::Quad;

/** Side of the square model input. Both DocAligner models were trained at 256 x 256. */
constexpr int MODEL_SIZE = 256;

// ---------------------------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------------------------

/** One ONNX model, run on the CPU through XNNPACK (fastest on phones without a usable NPU). */
class OnnxModel {
public:
  bool load(const std::string& path, int threads) {
    try {
      Ort::SessionOptions so;
      so.SetIntraOpNumThreads(threads);
      so.SetGraphOptimizationLevel(GraphOptimizationLevel::ORT_ENABLE_ALL);
      try {
        std::unordered_map<std::string, std::string> opts{{"intra_op_num_threads", std::to_string(threads)}};
        so.AppendExecutionProvider("XNNPACK", opts);
      } catch (...) {
        // Built without XNNPACK: the default CPU provider is used.
      }
      // Built apart, installed in one step: loading takes seconds on a slow phone, and frames
      // may be detected (without this model) meanwhile.
      auto session = std::make_unique<Ort::Session>(env_, path.c_str(), so);
      Ort::AllocatorWithDefaultOptions alloc;
      std::string inputName = session->GetInputNameAllocated(0, alloc).get();
      std::vector<std::string> outputNames;
      for (size_t i = 0; i < session->GetOutputCount(); i++) outputNames.push_back(session->GetOutputNameAllocated(i, alloc).get());
      std::lock_guard<std::mutex> lock(runMutex_);
      session_ = std::move(session);
      inputName_ = std::move(inputName);
      outputNames_ = std::move(outputNames);
      return true;
    } catch (...) {
      std::lock_guard<std::mutex> lock(runMutex_);
      session_.reset();
      return false;
    }
  }

  bool ready() const {
    std::lock_guard<std::mutex> lock(runMutex_);
    return session_ != nullptr;
  }

  /** Runs the model on a planar BGR 0..1 input (3 x MODEL_SIZE x MODEL_SIZE). */
  std::vector<std::vector<float>> run(const float* input) {
    std::vector<std::vector<float>> res;
    std::lock_guard<std::mutex> lock(runMutex_);
    if (!session_) return res;
    int64_t dims[4] = {1, 3, MODEL_SIZE, MODEL_SIZE};
    auto mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    auto tensor = Ort::Value::CreateTensor<float>(mem, const_cast<float*>(input), (size_t)3 * MODEL_SIZE * MODEL_SIZE, dims, 4);
    const char* in = inputName_.c_str();
    std::vector<const char*> outs;
    for (auto& s : outputNames_) outs.push_back(s.c_str());
    auto out = session_->Run(Ort::RunOptions{nullptr}, &in, &tensor, 1, outs.data(), outs.size());
    for (auto& o : out) {
      size_t n = o.GetTensorTypeAndShapeInfo().GetElementCount();
      const float* p = o.GetTensorData<float>();
      res.emplace_back(p, p + n);
    }
    return res;
  }

private:
  Ort::Env env_{ORT_LOGGING_LEVEL_ERROR, "PageFinder"};
  std::unique_ptr<Ort::Session> session_;
  std::string inputName_;
  std::vector<std::string> outputNames_;
  mutable std::mutex runMutex_;
};

/** What a model said: corners (TL, TR, BR, BL, normalized to the whole frame) and confidence. */
struct ModelQuad {
  bool found = false;
  Quad q;              // 8 numbers, normalized 0..1 over the frame
  double conf = 0;     // 0..1
  bool exact = false;  // from the heatmap model: within ~0.5% when its peaks are clear
  /** True when the outline can be shown even if no edges confirm it. */
  bool reliable() const { return found && (exact ? conf >= 0.5 : conf >= 0.9); }
  /** For choosing the reference outline: a clear heatmap answer beats the point model. */
  double trust() const { return found ? conf + (exact && conf >= 0.5 ? 1 : 0) : -1; }
};

/** Crop of the frame (normalized) the model input was taken from. */
struct Crop {
  double x0 = 0, y0 = 0, x1 = 1, y1 = 1;
  double w() const { return x1 - x0; }
  double h() const { return y1 - y0; }
};

/** Corners from the point model's output (normalized to the crop) back onto the frame. */
inline ModelQuad pointOutput(const std::vector<std::vector<float>>& out, const Crop& c) {
  ModelQuad m;
  if (out.size() < 2 || out[0].size() < 8 || out[1].empty()) return m;
  m.conf = out[1][0];
  if (m.conf < 0.5) return m;
  m.q.resize(8);
  for (int i = 0; i < 4; i++) {
    m.q[i * 2] = c.x0 + out[0][i * 2] * c.w();
    m.q[i * 2 + 1] = c.y0 + out[0][i * 2 + 1] * c.h();
  }
  m.found = true;
  return m;
}

/** Corners from the heatmap model's output (4 x 128 x 128), mapped onto the frame. */
inline ModelQuad heatOutput(const std::vector<std::vector<float>>& out, const Crop& c, double minPeak = 0.12) {
  ModelQuad m;
  if (out.empty() || out[0].size() < 4 * 128 * 128) return m;
  const int S = 128;
  m.q.resize(8);
  double conf = 0;
  int missing = -1;
  for (int k = 0; k < 4; k++) {
    const float* h = out[0].data() + (size_t)k * S * S;
    int bi = 0;
    for (int i = 1; i < S * S; i++)
      if (h[i] > h[bi]) bi = i;
    if (h[bi] < minPeak) {
      // One corner not seen (a finger, a shadow): completed from the other three below.
      if (missing >= 0) return m;
      missing = k;
      continue;
    }
    conf += h[bi] / 4;
    int bx = bi % S, by = bi / S;
    double sx = 0, sy = 0, sw = 0;
    for (int dy = -4; dy <= 4; dy++)
      for (int dx = -4; dx <= 4; dx++) {
        int x = bx + dx, y = by + dy;
        if (x < 0 || y < 0 || x >= S || y >= S) continue;
        float v = h[y * S + x];
        if (v < minPeak) continue;
        sx += (x + 0.5) * v;
        sy += (y + 0.5) * v;
        sw += v;
      }
    m.q[k * 2] = c.x0 + (sx / sw / S) * c.w();
    m.q[k * 2 + 1] = c.y0 + (sy / sw / S) * c.h();
  }
  if (missing >= 0) {
    // Parallelogram through the three seen corners; the edge search puts it right.
    int a = (missing + 3) % 4, b = (missing + 1) % 4, o = (missing + 2) % 4;
    m.q[missing * 2] = m.q[a * 2] + m.q[b * 2] - m.q[o * 2];
    m.q[missing * 2 + 1] = m.q[a * 2 + 1] + m.q[b * 2 + 1] - m.q[o * 2 + 1];
    conf *= 4.0 / 3.0 * 0.7;
  }
  m.conf = conf;
  m.found = true;
  m.exact = true;
  return m;
}

/**
 * Model input from a YUV 4:2:0 frame: the crop stretched to MODEL_SIZE square, planar BGR
 * (the models were trained on OpenCV images, which are BGR), float 0..1. Chroma may come as
 * separate U and V planes or one interleaved plane (then `v` is `u` offset by one byte); the
 * byte step between chroma samples is derived from the plane's size.
 */
inline void yuvToModelInput(const uint8_t* y, size_t yLen, int yStride, const uint8_t* u, size_t uLen, const uint8_t* v, size_t vLen,
                            int uvStride, int uvW, int uvH, int W, int H, const Crop& c, float* out) {
  const int S = MODEL_SIZE;
  int ps = uvW > 1 ? std::max(1, std::min(2, (int)jsRound((double)(uLen - (size_t)uvStride * (uvH - 1) - 1) / (uvW - 1)))) : 1;
  int plane = S * S;
  double x0 = c.x0 * W, y0 = c.y0 * H;
  double sx = c.w() * W / S, sy = c.h() * H / S;
  for (int oy = 0; oy < S; oy++) {
    int fy = std::max(0, std::min(H - 2, (int)(y0 + (oy + 0.5) * sy)));
    int cy = std::min(uvH - 1, fy >> 1);
    for (int ox = 0; ox < S; ox++) {
      int fx = std::max(0, std::min(W - 2, (int)(x0 + (ox + 0.5) * sx)));
      size_t r0 = (size_t)fy * yStride + fx;
      double Y = r0 + yStride + 1 < yLen ? (y[r0] + y[r0 + 1] + y[r0 + yStride] + y[r0 + yStride + 1]) * 0.25 : 128;
      size_t ci = (size_t)cy * uvStride + (size_t)std::min(uvW - 1, fx >> 1) * ps;
      double U = (ci < uLen ? u[ci] : 128) - 128.0, V = (ci < vLen ? v[ci] : 128) - 128.0;
      int i = oy * S + ox;
      out[i] = (float)(std::max(0.0, std::min(255.0, Y + 1.772 * U)) / 255.0);              // B
      out[plane + i] = (float)(std::max(0.0, std::min(255.0, Y - 0.344 * U - 0.714 * V)) / 255.0); // G
      out[plane * 2 + i] = (float)(std::max(0.0, std::min(255.0, Y + 1.402 * V)) / 255.0);  // R
    }
  }
}

/** Model input from packed RGB(A) pixels (`channels` 3 or 4). */
inline void rgbToModelInput(const uint8_t* px, int W, int H, int rowStride, int channels, const Crop& c, float* out) {
  const int S = MODEL_SIZE;
  int plane = S * S;
  double x0 = c.x0 * W, y0 = c.y0 * H;
  double sx = c.w() * W / S, sy = c.h() * H / S;
  for (int oy = 0; oy < S; oy++) {
    int fy = std::max(0, std::min(H - 1, (int)(y0 + (oy + 0.5) * sy)));
    for (int ox = 0; ox < S; ox++) {
      int fx = std::max(0, std::min(W - 1, (int)(x0 + (ox + 0.5) * sx)));
      const uint8_t* p = px + (size_t)fy * rowStride + (size_t)fx * channels;
      int i = oy * S + ox;
      out[i] = p[2] / 255.f;
      out[plane + i] = p[1] / 255.f;
      out[plane * 2 + i] = p[0] / 255.f;
    }
  }
}

/**
 * Runs the point model on a background thread. The camera thread hands over an input when the
 * worker is idle (never waits) and reads the newest answer, so live detection keeps its frame
 * rate while the model takes its time.
 */
class ModelWorker {
public:
  struct Output {
    ModelQuad quad;
    uint64_t seq = 0;
    std::chrono::steady_clock::time_point time;
  };

  ModelWorker(OnnxModel& model, bool heatmap)
      : model_(model), heatmap_(heatmap), input_((size_t)3 * MODEL_SIZE * MODEL_SIZE), pending_((size_t)3 * MODEL_SIZE * MODEL_SIZE) {}

  ~ModelWorker() {
    {
      std::lock_guard<std::mutex> lock(mutex_);
      stop_ = true;
    }
    cv_.notify_all();
    if (thread_.joinable()) thread_.join();
  }

  /** True if the worker is free: the caller may fill `input()` and `submit()`. */
  bool idle() {
    std::lock_guard<std::mutex> lock(mutex_);
    return !busy_ && !hasPending_;
  }

  float* input() { return pending_.data(); }

  void submit(const Crop& crop, uint64_t seq) {
    {
      std::lock_guard<std::mutex> lock(mutex_);
      if (busy_ || hasPending_) return;
      pendingCrop_ = crop;
      pendingSeq_ = seq;
      hasPending_ = true;
      if (!thread_.joinable()) thread_ = std::thread([this] { loop(); });
    }
    cv_.notify_one();
  }

  Output latest() {
    std::lock_guard<std::mutex> lock(mutex_);
    return latest_;
  }

private:
  void loop() {
    for (;;) {
      Crop crop;
      uint64_t seq;
      {
        std::unique_lock<std::mutex> lock(mutex_);
        cv_.wait(lock, [this] { return stop_ || hasPending_; });
        if (stop_) return;
        input_.swap(pending_);
        crop = pendingCrop_;
        seq = pendingSeq_;
        hasPending_ = false;
        busy_ = true;
      }
      ModelQuad q;
      try {
        auto out = model_.run(input_.data());
        q = heatmap_ ? heatOutput(out, crop) : pointOutput(out, crop);
      } catch (...) {
        q = ModelQuad{};
      }
      std::lock_guard<std::mutex> lock(mutex_);
      latest_ = {q, seq, std::chrono::steady_clock::now()};
      busy_ = false;
    }
  }

  OnnxModel& model_;
  bool heatmap_;
  std::vector<float> input_, pending_;
  Crop pendingCrop_;
  uint64_t pendingSeq_ = 0;
  bool hasPending_ = false, busy_ = false, stop_ = false;
  Output latest_;
  std::mutex mutex_;
  std::condition_variable cv_;
  std::thread thread_;
};

// ---------------------------------------------------------------------------------------------
// Image context and side scoring
// ---------------------------------------------------------------------------------------------

/** The small working image with its derived maps (computed once per frame, edges lazily). */
struct Context {
  int w = 0, h = 0;
  std::vector<uint8_t> g;  // blurred gray
  Gradients gr;
  std::vector<uint8_t> e;  // thin edges (lazy)
  bool haveEdges = false;

  void init(const std::vector<uint8_t>& gray, int W, int H) {
    w = W;
    h = H;
    g = pagedetector::blur3(gray, w, h);
    gr = pagedetector::gradients(g, w, h);
    haveEdges = false;
  }
  const std::vector<uint8_t>& edges() {
    if (!haveEdges) {
      e = pagedetector::edges(gr, w, h);
      haveEdges = true;
    }
    return e;
  }
  int at(double x, double y) const {
    int ix = (int)jsRound(x), iy = (int)jsRound(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return -1;
    return g[(size_t)iy * w + ix];
  }
};

/** What the brightness does across one side of a candidate. */
struct SideStats {
  double support = 0;   // share of samples with a clear step of the side's own polarity
  double contrast = 0;  // mean |inside - outside| of the step samples (0..255)
  double sharp = 0;     // how much of the step sits within 2 px (1 = crisp edge)
  double thin = 0;      // share of step samples that are a thin line (same brightness 5 px either side)
  int sign = 0;         // +1 lighter inside, -1 darker inside
  double border = 0;    // share of samples outside the image (a page bigger than the view)
  double inBand = -1;   // mean brightness 3-5 px inside the side (-1 = unknown)
  double outBand = -1;  // mean brightness 3-5 px outside the side
  double crisp = 0;     // near step / far step: 1 = the whole step happens within 2 px, low = a soft shadow edge
};

/** Median brightness well inside a quad (the document's own tone), or -1. */
inline double interiorMedian(const Context& c, const Quad& q) {
  std::vector<int> v;
  for (int a = 1; a <= 6; a++)
    for (int b = 1; b <= 6; b++) {
      double u = 0.2 + 0.6 * (a - 0.5) / 6, t = 0.2 + 0.6 * (b - 0.5) / 6;
      double tx = q[0] + (q[2] - q[0]) * u, ty = q[1] + (q[3] - q[1]) * u;
      double bx = q[6] + (q[4] - q[6]) * u, by = q[7] + (q[5] - q[7]) * u;
      int p = c.at(tx + (bx - tx) * t, ty + (by - ty) * t);
      if (p >= 0) v.push_back(p);
    }
  if (v.size() < 8) return -1;
  std::nth_element(v.begin(), v.begin() + v.size() / 2, v.end());
  return v[v.size() / 2];
}

/**
 * Whether a line with these bands is the document's own edge rather than a line inside it or
 * the edge of its shadow: just inside must look like the document, just outside must not.
 * Returns a factor 0.35..1 for a score.
 */
inline double edgeBandFactor(const SideStats& s, double ref) {
  if (ref < 0 || s.inBand < 0 || s.outBand < 0 || s.border > 0.5) return 1;
  double tol = std::max(14.0, s.contrast * 0.6);
  double f = 1;
  if (std::abs(s.inBand - ref) > tol) f *= 0.5;                               // inside is not the document (a shadow's edge)
  if (std::abs(s.outBand - ref) < std::max(6.0, s.contrast * 0.3)) f *= 0.7;  // outside still is (a printed line inside)
  return f;
}

/**
 * Samples the brightness profile across a side (A -> B, inside on the side of (cx, cy)).
 * The step at each sample is inside(2 px) - outside(2 px); the far step uses 5 px.
 */
inline SideStats sideStats(const Context& c, double ax, double ay, double bx, double by, double cx, double cy, int samples = 24) {
  SideStats s;
  double len = std::hypot(bx - ax, by - ay);
  if (len < 1) return s;
  double nx = -(by - ay) / len, ny = (bx - ax) / len;
  // Inward normal.
  if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
    nx = -nx;
    ny = -ny;
  }
  int pos = 0, neg = 0, border = 0, on = 0;
  double sumC = 0, sumSharp = 0, sumCrisp = 0, thin = 0, sumIn = 0, sumOut = 0;
  std::vector<double> steps;
  steps.reserve(samples);
  for (int k = 0; k < samples; k++) {
    double t = 0.06 + (0.88 * k) / (samples - 1);
    double px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
    int prof[13];
    bool out = false;
    for (int d = -6; d <= 6; d++) {
      int v = c.at(px + nx * d, py + ny * d);  // d > 0 = inside
      if (v < 0) {
        out = true;
        break;
      }
      prof[d + 6] = v;
    }
    if (out) {
      border++;
      continue;
    }
    double near = prof[6 + 2] - prof[6 - 2];
    double far = prof[6 + 5] - prof[6 - 5];
    double an = std::abs(near);
    if (an < 6) {
      steps.push_back(0);
      continue;
    }
    // The strongest 2 px step within +-2 px of the side.
    double best = 0;
    for (int d = -2; d <= 2; d++) best = std::max(best, std::abs((double)prof[6 + d + 1] - prof[6 + d - 1]));
    on++;
    sumC += an;
    sumSharp += std::min(1.0, best / an);
    sumCrisp += std::min(1.0, an / std::max(1.0, std::abs(far)));
    sumIn += (prof[6 + 3] + prof[6 + 4] + prof[6 + 5]) / 3.0;
    sumOut += (prof[6 - 3] + prof[6 - 4] + prof[6 - 5]) / 3.0;
    if (std::abs(far) < 0.4 * an && std::abs(far) < 8) thin++;
    if (near > 0) pos++;
    else neg++;
    steps.push_back(near);
  }
  int inside = samples - border;
  if (inside <= 0) {
    s.border = 1;
    return s;
  }
  s.sign = pos >= neg ? 1 : -1;
  int agree = s.sign > 0 ? pos : neg;
  s.border = (double)border / samples;
  // Samples off the image count as weak support: the page may be larger than the view.
  s.support = (agree + border * 0.5) / samples;
  s.contrast = on ? sumC / on : 0;
  s.sharp = on ? sumSharp / on : 0;
  s.thin = on ? thin / on : 0;
  if (on) {
    s.inBand = sumIn / on;
    s.outBand = sumOut / on;
    s.crisp = sumCrisp / on;
  }
  return s;
}

/** [minArea, maxArea, minAspect, maxAspect, idealAspect (0 = none)] */
struct Profile {
  double minArea, maxArea, minAspect, maxAspect, ideal;
};

inline Profile profileParams(int profile) {
  switch (profile) {
    case 1: return {0.02, 0.96, 1.15, 2.2, 1.586};  // card (ID-1 1.586, business ~1.75, passport 1.42)
    case 2: return {0.03, 0.995, 1.4, 12, 0};       // receipt
    case 3: return {0.08, 0.995, 1.0, 2.5, 0};      // board
    case 4: return {0.08, 0.995, 1.0, 2.4, 0};      // book
    default: return {0.04, 0.995, 1.0, 3.0, 0};     // page
  }
}

/**
 * The true long : short side ratio of the rectangle these corners show, undoing perspective
 * (Zhang & He 2007, as utils/pageAspect.ts; focal length taken as a phone camera's, 0.75 x the
 * frame's long side). A card seen at a slant looks squarer than it is; this does not. 0 when the
 * corners cannot be a rectangle in perspective.
 */
inline double trueAspect(const Quad& q, int w, int h) {
  double u0 = w / 2.0, v0 = h / 2.0, f = 0.75 * std::max(w, h);
  auto m = [&](int i) { return std::array<double, 3>{q[i * 2] - u0, q[i * 2 + 1] - v0, 1.0}; };
  auto cross = [](const std::array<double, 3>& a, const std::array<double, 3>& b) {
    return std::array<double, 3>{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
  };
  auto dot = [](const std::array<double, 3>& a, const std::array<double, 3>& b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
  // Corners in order round the quad: m1, m2, m4, m3 (m1-m2 one side, m1-m3 the other).
  auto m1 = m(0), m2 = m(1), m4 = m(2), m3 = m(3);
  double d2 = dot(cross(m2, m4), m3), d3 = dot(cross(m3, m4), m2);
  if (std::abs(d2) < 1e-9 || std::abs(d3) < 1e-9) return 0;
  double k2 = dot(cross(m1, m4), m3) / d2, k3 = dot(cross(m1, m4), m2) / d3;
  if (!(k2 > 0) || !(k3 > 0)) return 0;
  std::array<double, 3> n2{k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]};
  std::array<double, 3> n3{k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]};
  double a = n2[0] * n2[0] + n2[1] * n2[1] + f * f * n2[2] * n2[2];
  double b = n3[0] * n3[0] + n3[1] * n3[1] + f * f * n3[2] * n3[2];
  if (!(a > 0) || !(b > 0)) return 0;
  double r = std::sqrt(a / b);
  return r >= 1 ? r : 1 / r;
}

/**
 * Whether the inside of a quad is a 2-D code (QR, Aztec, Data Matrix): about as much dark as
 * light, in small modules, all over. A card's own face is mostly plain (text, a photo, a band).
 */
inline bool looksLikeCode(const Context& c, const Quad& q) {
  std::vector<int> v;
  v.reserve(256);
  for (int a = 0; a < 16; a++)
    for (int b = 0; b < 16; b++) {
      double u = 0.08 + 0.84 * (a + 0.5) / 16, t = 0.08 + 0.84 * (b + 0.5) / 16;
      double tx = q[0] + (q[2] - q[0]) * u, ty = q[1] + (q[3] - q[1]) * u;
      double bx = q[6] + (q[4] - q[6]) * u, by = q[7] + (q[5] - q[7]) * u;
      int p = c.at(tx + (bx - tx) * t, ty + (by - ty) * t);
      if (p >= 0) v.push_back(p);
    }
  if (v.size() < 128) return false;
  std::vector<int> sorted = v;
  std::sort(sorted.begin(), sorted.end());
  double light = sorted[sorted.size() * 9 / 10], darkest = sorted[sorted.size() / 10];
  if (light - darkest < 60) return false;  // no strong black-and-white pattern
  double mid = (light + darkest) / 2;
  int dark = 0;
  for (int x : v) dark += x < mid;
  double f = (double)dark / v.size();
  if (f < 0.28 || f > 0.72) return false;
  // Small modules: dark and light swap constantly between neighbouring samples. A dark band or
  // photo on a card swaps a few times only.
  if (v.size() != 256) return false;
  int flips = 0, pairs = 0;
  for (int a = 0; a < 16; a++)
    for (int b = 0; b < 15; b++) {
      flips += (v[a * 16 + b] < mid) != (v[a * 16 + b + 1] < mid);
      flips += (v[b * 16 + a] < mid) != (v[(b + 1) * 16 + a] < mid);
      pairs += 2;
    }
  return (double)flips / pairs > 0.25;
}

/**
 * Cards (ID-1 1.586, business cards ~1.75) are never square. A squarish outline full of a
 * black-and-white code is the QR code on an ID card's back, not the card.
 */
inline bool squareForCard(const Context& c, const Quad& q, const Profile& P) {
  if (P.ideal <= 0) return false;
  double t = trueAspect(q, c.w, c.h);
  bool squarish = pagedetector::quadAspect(q) < 1.3 || (t > 0 && t < 1.3);
  return squarish && looksLikeCode(c, q);
}

inline bool convex(const Quad& q) {
  int sgn = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4, k = (i + 2) % 4;
    double cr = (q[j * 2] - q[i * 2]) * (q[k * 2 + 1] - q[j * 2 + 1]) - (q[j * 2 + 1] - q[i * 2 + 1]) * (q[k * 2] - q[j * 2]);
    int s = cr > 0 ? 1 : cr < 0 ? -1 : 0;
    if (s == 0) return false;
    if (sgn == 0) sgn = s;
    else if (s != sgn) return false;
  }
  return true;
}

struct Scored {
  Quad q;
  double score = 0;    // quality weighted by size (for ranking candidates)
  double quality = 0;  // 0..1: how clearly the four sides are edges, size left out
  double support = 0, worst = 0, contrast = 0;
  int sign = 0;
};

/**
 * How much a quadrilateral looks like a document's outline. 0 = rejected. `backed` relaxes the
 * gates for a quad the corner model proposed (its shape is trusted more than a chance
 * alignment of lines; the edges still have to be there).
 */
inline int gridSides(const Context& c, const Quad& q);

inline Scored scoreQuad(const Context& c, const Quad& q, const Profile& P, bool backed) {
  Scored r;
  r.q = q;
  int w = c.w, h = c.h;
  if (!convex(q)) return r;
  double areaFrac = pagedetector::polyArea(q) / (w * h);
  if (areaFrac < P.minArea * (backed ? 0.6 : 1) || areaFrac > 0.995) return r;
  double ang[4];
  pagedetector::angles(q, ang);
  for (double a : ang)
    if (a < (backed ? 38 : 45) || a > (backed ? 142 : 135)) return r;
  double aspect = pagedetector::quadAspect(q);
  if (squareForCard(c, q, P)) return r;
  if (backed) {
    if (aspect > 14) return r;
  } else if (aspect < P.minAspect * 0.9 || aspect > P.maxAspect * 1.1) {
    return r;
  }
  double minSide = 1e9;
  int borderSides = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    minSide = std::min(minSide, std::hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]));
    double mx = (q[i * 2] + q[j * 2]) / 2, my = (q[i * 2 + 1] + q[j * 2 + 1]) / 2;
    if (mx <= 2 || my <= 2 || mx >= w - 3 || my >= h - 3) borderSides++;
  }
  if (minSide < std::min(w, h) * 0.07) return r;
  if (borderSides >= (backed ? 3 : 2)) return r;
  for (int i = 0; i < 4; i++) {
    double x = q[i * 2], y = q[i * 2 + 1];
    if (x < -w * 0.1 || y < -h * 0.1 || x > w * 1.1 || y > h * 1.1) return r;
  }
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  double sup = 0, worst = 1, con = 0, sharp = 0;
  int weak = 0, pos = 0, neg = 0;
  double minSup = backed ? 0.3 : 0.45;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    SideStats s = sideStats(c, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1], cx, cy);
    if (s.support < minSup) {
      if (!backed) return r;
      weak++;
      if (weak > 1) return r;
    }
    if (s.thin > (backed ? 0.8 : 0.6) && s.border < 0.5) return r;  // a printed line, not an edge
    if (s.sharp < 0.3 && s.border < 0.5) return r;                  // a soft shadow, not an edge
    sup += s.support / 4;
    worst = std::min(worst, s.support);
    con += std::min(1.0, s.contrast / 24) / 4;
    sharp += s.sharp / 4;
    if (s.sign > 0) pos++;
    else if (s.sign < 0) neg++;
  }
  if (sup < (backed ? 0.5 : 0.62)) return r;
  // A page's edge ends at its corners. An edge that carries on past both corners on two or more
  // sides is a line of a grid (a tile among tiles, a window pane), not a page.
  int continuing = gridSides(c, q);
  if (continuing >= 2 && !backed) return r;
  double gridPenalty = continuing >= 2 ? 0.5 : 1;
  double polarity = (double)std::max(pos, neg) / 4;  // 1 when all sides agree (page lighter, or darker, all round)
  double fit = P.ideal > 0 && !backed ? std::max(0.6, 1 - std::abs(std::log(aspect / P.ideal))) : 1;
  r.quality = sup * (0.5 + 0.5 * worst) * (0.5 + 0.5 * con) * (0.6 + 0.4 * sharp) * (0.7 + 0.3 * polarity) * gridPenalty;
  r.score = std::sqrt(areaFrac) * r.quality * fit;
  r.support = sup;
  r.worst = worst;
  r.contrast = con;
  r.sign = pos >= neg ? 1 : -1;
  return r;
}

/** A bright quantile (0..1) of the strip just outside a line (offsets `from`..`to` along the outward normal), or -1. */
inline double stripLevel(const Context& c, double ax, double ay, double bx, double by, double ox, double oy, double from, double to, double quantile = 0.8) {
  std::vector<int> v;
  for (int k = 0; k < 24; k++) {
    double t = 0.06 + (0.88 * k) / 23;
    double px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
    for (double d = from; d <= to; d += 1) {
      int p = c.at(px + ox * d, py + oy * d);
      if (p >= 0) v.push_back(p);
    }
  }
  if (v.size() < 12) return -1;
  size_t k = std::min(v.size() - 1, (size_t)(v.size() * quantile));
  std::nth_element(v.begin(), v.begin() + k, v.end());
  return v[k];
}

/**
 * A sheet on a stack (a notebook with its cover showing, a pad, papers on papers): the outline
 * found is the stack's, its strongest edge, with what lies below the top sheet showing past it
 * on some sides. Each side looks a little way inward for the top sheet's own edge: a crisp,
 * full-length step of the same polarity, with the page's tone just inside it. The sheet is taken
 * for real when two sides that meet at a corner have one (a stack shows at a corner; a colour
 * bar printed across the top of a letterhead is one side, and stays). The result must still be
 * a document outline nearly as clear as the stack's, and most of its size. Cards are printed to
 * their edges and are never a stack: they keep their outline.
 */
inline Quad topSheet(const Context& c, const Quad& q, const Profile& P, std::string& debug) {
  int w = c.w, h = c.h;
  if (P.ideal > 0) return q;
  double ref = interiorMedian(c, q);
  if (ref < 0 || q.size() != 8) return q;
  Scored outer = scoreQuad(c, q, P, true);
  if (outer.score <= 0) return q;
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  struct Opt {
    bool found = false, strong = false;
    double da = 0, db = 0, score = 0, band = -1;
  };
  Opt opts[4];
  bool verbose = getenv("SHEET_VERBOSE") != nullptr;
  int dumpSide = getenv("SHEET_SIDE") ? atoi(getenv("SHEET_SIDE")) : -1;
  // Past the stack's own edge (a few pixels wide once blurred).
  double minIn = std::max(4.0, std::min(w, h) * 0.015);
  std::array<std::array<double, 4>, 4> lines;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    lines[i] = {ax, ay, bx - ax, by - ay};
    double len = std::max(1.0, std::hypot(bx - ax, by - ay));
    // Inward normal.
    double nx = -(by - ay) / len, ny = (bx - ax) / len;
    double mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (nx * (cx - mx) + ny * (cy - my) < 0) {
      nx = -nx;
      ny = -ny;
    }
    SideStats os = sideStats(c, ax, ay, bx, by, cx, cy, 24);
    if (os.sign == 0 || os.border > 0.3) continue;
    double depth = std::abs(nx * (cx - mx) + ny * (cy - my));
    double maxIn = depth * 0.2;  // a tenth of the page's extent: the sheet is nearly the stack
    if (maxIn < minIn + 1) continue;
    Opt& o = opts[i];
    auto tryAt = [&](double da, double db) {
      double x0 = ax + nx * da, y0 = ay + ny * da, x1 = bx + nx * db, y1 = by + ny * db;
      SideStats s = sideStats(c, x0, y0, x1, y1, cx, cy, 24);
      if (dumpSide == i) {
        char b[160];
        snprintf(b, sizeof b, "  try%d da=%.0f db=%.0f sup=%.2f con=%.0f crisp=%.2f thin=%.2f sign=%d/%d in=%.0f border=%.2f\n", i, da, db, s.support, s.contrast, s.crisp,
                 s.thin, s.sign, os.sign, s.inBand, s.border);
        debug += b;
      }
      // A full-length edge with the page just inside it. A strong one (the sheet's edge over a
      // cover or a shadow) stands on its own; a faint one (the sheet's edge beside a spiral, on
      // the sheet below) counts only next to a strong one.
      if (s.border > 0.3 || s.support < 0.8 || s.contrast < 12 || s.thin > 0.5 || s.crisp < 0.4) return;
      // Inside must be the page: its tone, allowing for shading towards the edge and a spiral's
      // coils along it. (A dark block printed on the page is far darker than that.)
      if (s.inBand < 0 || std::abs(s.inBand - ref) > std::max(std::max(14.0, 0.3 * ref), s.contrast * 0.6)) return;
      // Its own step, not the tail of the stack's edge: the step must not grow towards that edge.
      if (da > 2 && db > 2) {
        SideStats t = sideStats(c, ax + nx * (da - 2), ay + ny * (da - 2), bx + nx * (db - 2), by + ny * (db - 2), cx, cy, 24);
        if (t.support >= 0.8 && s.contrast < 0.9 * t.contrast) return;
      }
      bool strong = s.contrast >= 25 && s.crisp >= 0.6;
      double sc = s.support * (0.4 + 0.6 * std::min(1.0, s.contrast / 30)) * s.crisp;
      double off = (da + db) / 2;
      if (o.found && (o.strong > strong || (o.strong == strong && sc <= o.score))) return;
      // What lies between this edge and the stack's must not be plain paper: a cover, a shadow,
      // a spiral. A line with paper beyond it is a line on the page (a rule, a footer).
      double band = stripLevel(c, x0, y0, x1, y1, -nx, -ny, 2, std::max(3.0, off), 0.5);
      if (band < 0 || band > 0.85 * ref) return;
      if (verbose) {
        char b[120];
        snprintf(b, sizeof b, "  side%d da=%.0f db=%.0f sup=%.2f con=%.0f crisp=%.2f thin=%.2f band=%.0f sc=%.2f\n", i, da, db, s.support, s.contrast, s.crisp, s.thin, band, sc);
        debug += b;
      }
      o = {true, strong, da, db, sc, band};
    };
    for (double da = minIn; da <= maxIn + 0.01; da += 2)
      for (double db = minIn; db <= maxIn + 0.01; db += 2) tryAt(da, db);
    if (o.found) {
      double ca = o.da, cb = o.db;
      for (double da = std::max(minIn, ca - 1); da <= ca + 1.01; da++)
        for (double db = std::max(minIn, cb - 1); db <= cb + 1.01; db++)
          if (da != ca || db != cb) tryAt(da, db);
    }
  }
  // A side moves when it is strong and meets another found side at a corner, or faint and
  // meets a strong one there. A strong edge on its own moves only when it is tilted against
  // the stack's edge: the sheet lies askew on the cover. A colour bar printed across the top
  // of a letterhead is parallel to the page's edge, and stays.
  bool move[4];
  int moved = 0;
  for (int i = 0; i < 4; i++) {
    const Opt &o = opts[i], &a = opts[(i + 3) % 4], &b = opts[(i + 1) % 4];
    bool tilted = std::abs(o.da - o.db) >= std::max(4.0, 0.5 * std::max(o.da, o.db));
    move[i] = o.found && (o.strong ? (a.found || b.found || tilted) : (a.strong || b.strong));
    moved += move[i];
  }
  {
    char b[200];
    snprintf(b, sizeof b, "sheet %dx%d ref=%.0f sides:", w, h, ref);
    debug += b;
    for (int i = 0; i < 4; i++) {
      snprintf(b, sizeof b, " [%d%s%s da=%.0f db=%.0f sc=%.2f band=%.0f]", (int)opts[i].found, opts[i].strong ? "S" : "", move[i] ? "m" : "", opts[i].da, opts[i].db, opts[i].score,
               opts[i].band);
      debug += b;
    }
    debug += "\n";
  }
  if (moved == 0) return q;
  for (int i = 0; i < 4; i++) {
    if (!move[i]) continue;
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    double len = std::max(1.0, std::hypot(bx - ax, by - ay));
    double nx = -(by - ay) / len, ny = (bx - ax) / len;
    if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
      nx = -nx;
      ny = -ny;
    }
    double x0 = ax + nx * opts[i].da, y0 = ay + ny * opts[i].da, x1 = bx + nx * opts[i].db, y1 = by + ny * opts[i].db;
    lines[i] = {x0, y0, x1 - x0, y1 - y0};
  }
  Quad out;
  for (int i = 0; i < 4; i++) {
    const auto& a = lines[(i + 3) % 4];
    const auto& b = lines[i];
    double det = a[2] * b[3] - a[3] * b[2];
    if (std::abs(det) < 1e-6) return q;
    double t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    out.push_back(a[0] + a[2] * t);
    out.push_back(a[1] + a[3] * t);
  }
  if (!convex(out)) return q;
  if (pagedetector::polyArea(out) < 0.7 * pagedetector::polyArea(q)) return q;
  Scored inner = scoreQuad(c, out, P, true);
  {
    char b[120];
    snprintf(b, sizeof b, "sheet inner quality=%.2f outer=%.2f\n", inner.quality, outer.quality);
    debug += b;
  }
  if (inner.score <= 0 || inner.quality < 0.5 * outer.quality) return q;
  return out;
}

/**
 * Moves each side of a rough outline onto the strongest nearby straight brightness step. The
 * side's two ends move separately (so a tilted side straightens), first on a coarse grid, then
 * finely. Sides with no better line nearby stay. Works for light and dark documents alike.
 */
inline Quad snapSides(const Context& c, const Quad& q, double reachFrac = 0.1, double inwardFrac = 0.16) {
  int w = c.w, h = c.h;
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  double reach = std::max(4.0, std::min(w, h) * reachFrac);
  double inward = std::max(4.0, std::min(w, h) * inwardFrac);
  std::array<std::array<double, 4>, 4> lines;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    double len = std::hypot(bx - ax, by - ay);
    if (len < 1) len = 1;
    // Outward normal.
    double nx = -(by - ay) / len, ny = (bx - ax) / len;
    if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    double maxIn = std::min(inward, std::abs(nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2)) * 0.6);
    auto lineScore = [&](double da, double db) {
      double x0 = ax + nx * da, y0 = ay + ny * da, x1 = bx + nx * db, y1 = by + ny * db;
      SideStats s = sideStats(c, x0, y0, x1, y1, cx, cy, 20);
      if (s.support < 0.3) return -1.0;
      if (s.thin > 0.7 && s.border < 0.5) return -1.0;   // a printed line, not an edge
      if (s.crisp < 0.6 && s.border < 0.5) return -1.0;  // a soft shadow edge, not the document's
      // The document's edge is the outermost crisp line nearby: rows of text, a ruled line or a
      // colour band lie just inside it. So a line a little further out counts more, one further
      // in less; far from the start (a tile joint, the table's edge) the preference turns into
      // a cost.
      double off = (da + db) / 2;
      double near = std::max(3.0, std::min(w, h) * 0.03);
      double outward = 0.4 * std::max(-1.0, std::min(1.0, off / near)) - 0.3 * std::max(0.0, (std::abs(off) - near) / near);
      return s.support * (0.4 + 0.6 * std::min(1.0, s.contrast / 30)) * (0.5 + 0.5 * s.sharp) * (1 + outward);
    };
    double best = lineScore(0, 0), bestA = 0, bestB = 0;
    double base = best;
    auto tryAt = [&](double da, double db) {
      double s = lineScore(da, db);
      if (s > best) {
        best = s;
        bestA = da;
        bestB = db;
      }
    };
    // Parallel shifts first, then tilts around the best shift, then single pixels.
    for (double d = -maxIn; d <= reach + 0.01; d += 2) tryAt(d, d);
    {
      double ca = bestA, cb = bestB;
      for (double da = ca - 6; da <= ca + 6.01; da += 2)
        for (double db = cb - 6; db <= cb + 6.01; db += 2)
          if (da != ca || db != cb) tryAt(da, db);
    }
    if (best > 0) {
      double ca = bestA, cb = bestB;
      for (double da = ca - 1; da <= ca + 1.01; da++)
        for (double db = cb - 1; db <= cb + 1.01; db++) tryAt(da, db);
    }
    // Only a clearly better line is worth moving to.
    if (best <= 0 || best < base + 0.02) {
      bestA = bestB = 0;
    }
    lines[i] = {ax + nx * bestA, ay + ny * bestA, (bx + nx * bestB) - (ax + nx * bestA), (by + ny * bestB) - (ay + ny * bestA)};
  }
  Quad out;
  double limit = std::max(reach, inward) * 1.8;
  for (int i = 0; i < 4; i++) {
    const auto& a = lines[(i + 3) % 4];
    const auto& b = lines[i];
    double det = a[2] * b[3] - a[3] * b[2];
    if (std::abs(det) < 1e-6) {
      out.push_back(q[i * 2]);
      out.push_back(q[i * 2 + 1]);
      continue;
    }
    double t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    double x = a[0] + a[2] * t, y = a[1] + a[3] * t;
    if (std::hypot(x - q[i * 2], y - q[i * 2 + 1]) > limit) {
      out.push_back(q[i * 2]);
      out.push_back(q[i * 2 + 1]);
    } else {
      out.push_back(x);
      out.push_back(y);
    }
  }
  return out;
}

/** Overlap of two quads (0..1) by sampling: good enough to tell "the same outline". */
inline double quadOverlap(const Quad& a, const Quad& b, double* insideFrac = nullptr) {
  auto inside = [](const Quad& q, double x, double y) {
    int sgn = 0;
    for (int i = 0; i < 4; i++) {
      int j = (i + 1) % 4;
      double cr = (q[j * 2] - q[i * 2]) * (y - q[i * 2 + 1]) - (q[j * 2 + 1] - q[i * 2 + 1]) * (x - q[i * 2]);
      int s = cr > 0 ? 1 : cr < 0 ? -1 : 0;
      if (s == 0) continue;
      if (sgn == 0) sgn = s;
      else if (s != sgn) return false;
    }
    return true;
  };
  double minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (int i = 0; i < 4; i++) {
    minX = std::min({minX, a[i * 2], b[i * 2]});
    maxX = std::max({maxX, a[i * 2], b[i * 2]});
    minY = std::min({minY, a[i * 2 + 1], b[i * 2 + 1]});
    maxY = std::max({maxY, a[i * 2 + 1], b[i * 2 + 1]});
  }
  int inter = 0, uni = 0, onlyA = 0;
  const int N = 24;
  for (int i = 0; i < N; i++)
    for (int j = 0; j < N; j++) {
      double x = minX + (maxX - minX) * (i + 0.5) / N, y = minY + (maxY - minY) * (j + 0.5) / N;
      bool ia = inside(a, x, y), ib = inside(b, x, y);
      inter += ia && ib;
      uni += ia || ib;
      onlyA += ia;
    }
  if (insideFrac) *insideFrac = onlyA ? (double)inter / onlyA : 0;
  return uni ? (double)inter / uni : 0;
}

/** How many sides' edges carry on past both corners (a tile among tiles, a pane of a grid). */
inline int gridSides(const Context& c, const Quad& q) {
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  int continuing = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    double dx = (bx - ax) * 0.3, dy = (by - ay) * 0.3;
    SideStats e1 = sideStats(c, ax - dx * 0.25, ay - dy * 0.25, ax - dx, ay - dy, cx, cy, 8);
    SideStats e2 = sideStats(c, bx + dx * 0.25, by + dy * 0.25, bx + dx, by + dy, cx, cy, 8);
    if (e1.support >= 0.6 && e2.support >= 0.6) continuing++;
  }
  return continuing;
}

// ---------------------------------------------------------------------------------------------
// Classical candidates
// ---------------------------------------------------------------------------------------------

/** Outlines from straight lines: every pair of near-parallel line pairs that cross as a sane quad. */
inline void lineCandidates(Context& c, const Profile& P, std::vector<Scored>& out) {
  int w = c.w, h = c.h;
  const auto& e = c.edges();
  auto lines = pagedetector::houghLines(e, c.gr, w, h, 30, true);
  int n = (int)lines.size();
  std::vector<std::pair<int, int>> pairs;
  double minGap = std::min(w, h) * 0.08;
  for (int i = 0; i < n; i++)
    for (int j = i + 1; j < n; j++) {
      double dot = lines[i].c * lines[j].c + lines[i].s * lines[j].s;
      if (std::abs(dot) < 0.82) continue;
      double di = lines[i].c * (w / 2.0) + lines[i].s * (h / 2.0) - lines[i].r;
      double dj = lines[j].c * (w / 2.0) + lines[j].s * (h / 2.0) - lines[j].r;
      double sg = dot > 0 ? 1 : -1;
      if (std::abs(di - sg * dj) < minGap) continue;
      pairs.push_back({i, j});
    }
  for (size_t p = 0; p < pairs.size(); p++)
    for (size_t r = p + 1; r < pairs.size(); r++) {
      auto A = pairs[p], B = pairs[r];
      if (A.first == B.first || A.first == B.second || A.second == B.first || A.second == B.second) continue;
      double dot = lines[A.first].c * lines[B.first].c + lines[A.first].s * lines[B.first].s;
      if (std::abs(dot) > 0.7) continue;
      double x1, y1, x2, y2, x3, y3, x4, y4;
      if (!pagedetector::crossLines(lines[A.first], lines[B.first], x1, y1) || !pagedetector::crossLines(lines[A.first], lines[B.second], x2, y2) ||
          !pagedetector::crossLines(lines[A.second], lines[B.second], x3, y3) || !pagedetector::crossLines(lines[A.second], lines[B.first], x4, y4))
        continue;
      Quad q = pagedetector::orderQuad({x1, y1, x2, y2, x3, y3, x4, y4});
      // Cheap first look: a few edge pixels must lie along every side.
      bool plausible = true;
      for (int i = 0; i < 4 && plausible; i++) {
        int j = (i + 1) % 4;
        int hits = 0, tried = 0;
        for (int k = 1; k <= 7; k++) {
          double t = k / 8.0;
          int x = (int)jsRound(q[i * 2] + (q[j * 2] - q[i * 2]) * t), y = (int)jsRound(q[i * 2 + 1] + (q[j * 2 + 1] - q[i * 2 + 1]) * t);
          if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
          tried++;
          bool hit = false;
          for (int dy = -2; dy <= 2 && !hit; dy++)
            for (int dx = -2; dx <= 2; dx++)
              if (e[(size_t)(y + dy) * w + x + dx]) {
                hit = true;
                break;
              }
          hits += hit;
        }
        if (tried >= 3 && hits < tried * 0.5) plausible = false;
      }
      if (!plausible) continue;
      Scored s = scoreQuad(c, q, P, false);
      if (s.score > 0) out.push_back(s);
    }
}

/** Outlines of bright and of dark regions (a sheet on a table, a dark card on a desk). */
inline void regionCandidates(Context& c, const Profile& P, std::vector<Scored>& out) {
  int w = c.w, h = c.h;
  double minSpan = std::min(w, h) * 0.1;
  std::vector<std::pair<int, bool>> thresholds;  // value, bright-side
  for (int t : pagedetector::brightThresholds(c.g)) thresholds.push_back({t, true});
  {
    std::vector<uint32_t> hist(256, 0);
    for (uint8_t v : c.g) hist[v]++;
    double total = (double)c.g.size();
    for (double p : {0.14, 0.26, 0.4}) {
      double acc = 0;
      int t = 255;
      for (int v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= total * p) {
          t = v;
          break;
        }
      }
      if (t > 15 && t < 240) thresholds.push_back({t, false});
    }
  }
  std::vector<uint8_t> m(c.g.size());
  std::vector<Quad> seen;  // outlines already snapped and scored (the same sheet shows up at several thresholds)
  for (auto [t, bright] : thresholds) {
    for (size_t i = 0; i < c.g.size(); i++) m[i] = bright ? (c.g[i] > t) : (c.g[i] < t);
    auto er = pagedetector::erode1(m, w, h);
    int perThreshold = 0;
    for (const auto& o : pagedetector::componentOutlines(er, w, h, minSpan)) {
      if (perThreshold++ >= 5) break;
      auto hull = pagedetector::simplifyHull(pagedetector::convexHull(o), 12);
      Quad q;
      if (!pagedetector::bestQuad(hull, q)) continue;
      Quad oq = pagedetector::orderQuad(q);
      bool dup = false;
      for (const auto& s : seen)
        if (quadOverlap(s, oq) > 0.9) {
          dup = true;
          break;
        }
      if (dup) continue;
      seen.push_back(oq);
      double qx = (oq[0] + oq[2] + oq[4] + oq[6]) / 4, qy = (oq[1] + oq[3] + oq[5] + oq[7]) / 4;
      Quad grown;
      for (int i = 0; i < 4; i++) {
        double dx = oq[i * 2] - qx, dy = oq[i * 2 + 1] - qy;
        double d = std::hypot(dx, dy);
        if (d == 0) d = 1;
        grown.push_back(oq[i * 2] + (dx / d) * 1.5);
        grown.push_back(oq[i * 2 + 1] + (dy / d) * 1.5);
      }
      if (pagedetector::polyArea(grown) / (w * h) < P.minArea) continue;
      Quad snapped = pagedetector::refineQuad(snapSides(c, grown, 0.06, 0.1), c.edges(), w, h);
      Scored s = scoreQuad(c, snapped, P, false);
      if (s.score > 0) out.push_back(s);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Full-resolution refinement
// ---------------------------------------------------------------------------------------------

/**
 * Pins the corners on the full-size luma plane. Along each side, ~48 points look across the
 * side for brightness steps; straight lines through those steps are candidates for the edge.
 * The document's edge is the strongest line that has the document's own tone just inside it
 * and something else just outside: a printed border or a ruled line inside the page has paper
 * on both sides, the edge of the page's shadow has shadow inside. A straight line is then
 * fitted through that line's points with outliers (text, a finger, a glare) dropped. Sides
 * without a clear line keep their coarse position. `nq` and the result are normalized.
 */
inline std::vector<double> refineFullRes(const uint8_t* Y, size_t len, int W, int H, int stride, const std::vector<double>& nq,
                                         double maxMoveFrac = 0.035, bool preferOuter = true) {
  using pagedetector::sampleLuma;
  double q[8];
  for (int i = 0; i < 4; i++) {
    q[i * 2] = nq[i * 2] * W;
    q[i * 2 + 1] = nq[i * 2 + 1] * H;
  }
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const double R = std::max(6.0, std::max(W, H) * 0.02);
  struct L {
    double px, py, dx, dy;
  };
  L lines[4];
  for (int s = 0; s < 4; s++) {
    int e = (s + 1) % 4;
    double ax = q[s * 2], ay = q[s * 2 + 1], bx = q[e * 2], by = q[e * 2 + 1];
    double len2 = std::hypot(bx - ax, by - ay);
    lines[s] = {ax, ay, bx - ax, by - ay};
    if (len2 < 20) continue;
    double ux = (bx - ax) / len2, uy = (by - ay) / len2;
    // Inward normal: d > 0 is inside the document.
    double nx = -uy, ny = ux;
    if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const int N = 48;
    int steps = (int)std::ceil(R);
    struct Peak {
      int k;
      double d, x, y, str;
      int sign;      // +1: lighter inside
      double crisp;  // 2 px step / 8 px step: 1 = crisp edge, low = soft shadow
    };
    std::vector<Peak> peaks;
    int votesK = 0;
    std::vector<double> prof(2 * steps + 3), gd(2 * steps + 1);
    for (int k = 0; k < N; k++) {
      double t = 0.06 + 0.88 * k / (N - 1);
      double sx = ax + (bx - ax) * t, sy = ay + (by - ay) * t;
      bool off = false;
      for (int d = -steps - 1; d <= steps + 1; d++) {
        double x = sx + nx * d, y = sy + ny * d;
        if (x < 1 || y < 1 || x >= W - 2 || y >= H - 2) {
          off = true;
          break;
        }
        double v = 0;
        for (int a = -1; a <= 1; a++) v += sampleLuma(Y, len, W, H, stride, x + ux * a * 1.5, y + uy * a * 1.5);
        prof[d + steps + 1] = v / 3;
      }
      if (off) continue;
      double strongest = 0;
      for (int d = -steps; d <= steps; d++) {
        gd[d + steps] = (prof[d + steps + 2] - prof[d + steps]) / 2;  // inside minus outside
        strongest = std::max(strongest, std::abs(gd[d + steps]));
      }
      if (strongest < 5) continue;
      votesK++;
      double floor = std::max(5.0, strongest * 0.3);
      for (int d = -steps + 1; d <= steps - 1; d++) {
        double g = gd[d + steps];
        if (std::abs(g) < floor || std::abs(g) < std::abs(gd[d + steps - 1]) || std::abs(g) < std::abs(gd[d + steps + 1])) continue;
        double gm = gd[d + steps - 1], gp = gd[d + steps + 1];
        double denom = gm - 2 * g + gp;
        double off2 = std::abs(denom) > 1e-6 ? 0.5 * (gm - gp) / denom : 0;
        off2 = std::max(-0.5, std::min(0.5, off2));
        double dd = d + off2;
        int lo = std::max(0, d + steps + 1 - 4), hi = std::min(2 * steps + 2, d + steps + 1 + 4);
        double farStep = std::abs(prof[hi] - prof[lo]);
        peaks.push_back({k, dd, sx + nx * dd, sy + ny * dd, std::abs(g), g > 0 ? 1 : -1, std::min(1.0, 2 * std::abs(g) / std::max(1.0, farStep))});
      }
    }
    if (votesK < 12) continue;
    // Straight lines through the peaks: offset = a + b * k. Proposed by pairs of peaks far apart.
    struct Cand {
      double a, b;
      int votes;
      double strength;
      int sign;
      double crisp;
    };
    std::vector<Cand> cands;
    const double tol = 1.2;
    const double maxSlope = 0.15 * len2 * 0.88 / (N - 1);
    for (size_t i = 0; i < peaks.size(); i++)
      for (size_t j = i + 1; j < peaks.size(); j++) {
        if (std::abs(peaks[j].k - peaks[i].k) < N / 3 || peaks[i].sign != peaks[j].sign) continue;
        double b = (peaks[j].d - peaks[i].d) / (peaks[j].k - peaks[i].k);
        if (std::abs(b) > maxSlope) continue;
        double a = peaks[i].d - b * peaks[i].k;
        bool dup = false;
        for (const auto& c : cands)
          if (c.sign == peaks[i].sign && std::abs(c.a - a) < 0.6 && std::abs((c.b - b) * N) < 0.8) {
            dup = true;
            break;
          }
        if (dup) continue;
        int votes = 0, lastK = -1, cnt = 0;
        double str = 0, crisp = 0;
        for (const auto& p : peaks) {
          if (p.sign != peaks[i].sign || std::abs(p.d - (a + b * p.k)) > tol) continue;
          str += p.str;
          crisp += p.crisp;
          cnt++;
          if (p.k != lastK) votes++;
          lastK = p.k;
        }
        cands.push_back({a, b, votes, str, peaks[i].sign, cnt ? crisp / cnt : 0});
      }
    if (cands.empty()) continue;
    int bestVotes = 0;
    for (const auto& c : cands) bestVotes = std::max(bestVotes, c.votes);
    if (bestVotes < 12 || bestVotes < (int)(N * 0.3)) continue;
    // Which line is the document's edge: a crisp one (a shadow's edge is soft), and among those
    // the outer ones count more (a printed border, a ruled line or a colour band lies inside).
    const Cand* pick = nullptr;
    double pickRank = -1;
    bool anyCrisp = false;
    for (const auto& c : cands) anyCrisp = anyCrisp || (c.crisp >= 0.55 && c.votes >= std::max(12, (int)(bestVotes * 0.6)));
    for (const auto& c : cands) {
      if (c.votes < std::max(12, (int)(bestVotes * 0.6))) continue;
      if (anyCrisp && c.crisp < 0.55) continue;
      double outward = std::max(-1.0, std::min(1.0, -(c.a + c.b * (N - 1) / 2.0) / R));  // d > 0 is inside
      // Strength counts only up to a clear step: black print on paper must not outrank the
      // paper's own, fainter edge. A line already known to be the top sheet's edge (a stack's
      // edge lies just outside it) prefers the nearest line instead.
      double rank = c.votes * std::min(1.0, c.strength / c.votes / 12) * (preferOuter ? 1 + 0.4 * outward : 1 - 0.5 * std::abs(outward));
      if (rank > pickRank) {
        pickRank = rank;
        pick = &c;
      }
    }
    if (!pick) continue;
    std::vector<double> ptsX, ptsY, strength;
    std::vector<int> idx;
    {
      int lastK = -1;
      for (const auto& p : peaks) {
        if (p.sign != pick->sign || std::abs(p.d - (pick->a + pick->b * p.k)) > tol || p.k == lastK) continue;
        lastK = p.k;
        idx.push_back((int)ptsX.size());
        ptsX.push_back(p.x);
        ptsY.push_back(p.y);
        strength.push_back(p.str);
      }
    }
    double mx = 0, my = 0, dx = ux, dy = uy;
    for (int iter = 0; iter < 3 && idx.size() >= 10; iter++) {
      double sw = 0;
      mx = my = 0;
      for (int i : idx) {
        mx += ptsX[i] * strength[i];
        my += ptsY[i] * strength[i];
        sw += strength[i];
      }
      mx /= sw;
      my /= sw;
      double cxx = 0, cxy = 0, cyy = 0;
      for (int i : idx) {
        double ex = ptsX[i] - mx, ey = ptsY[i] - my;
        cxx += ex * ex * strength[i];
        cxy += ex * ey * strength[i];
        cyy += ey * ey * strength[i];
      }
      double ang = 0.5 * std::atan2(2 * cxy, cxx - cyy);
      dx = std::cos(ang);
      dy = std::sin(ang);
      double tol2 = iter == 0 ? 2.0 : 1.2;
      std::vector<int> kept;
      for (int i : idx) {
        double res = std::abs((ptsX[i] - mx) * -dy + (ptsY[i] - my) * dx);
        if (res <= tol2) kept.push_back(i);
      }
      if (kept.size() < 10) break;
      idx.swap(kept);
    }
    if (idx.size() < 10 || idx.size() < (size_t)(N * 0.3)) continue;
    if (std::abs(dx * uy - dy * ux) > 0.15) continue;
    lines[s] = {mx, my, dx, dy};
  }
  std::vector<double> out(8);
  double maxMove = std::max(W, H) * maxMoveFrac;
  for (int i = 0; i < 4; i++) {
    const L& a = lines[(i + 3) % 4];
    const L& b = lines[i];
    double det = a.dx * b.dy - a.dy * b.dx;
    double x = q[i * 2], y = q[i * 2 + 1];
    if (std::abs(det) > 1e-6) {
      double t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / det;
      double rx = a.px + a.dx * t, ry = a.py + a.dy * t;
      if (std::hypot(rx - x, ry - y) <= maxMove) {
        x = rx;
        y = ry;
      }
    }
    out[i * 2] = x / W;
    out[i * 2 + 1] = y / H;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The finder
// ---------------------------------------------------------------------------------------------

/** Milliseconds spent per stage since start (for profiling in tests). */
struct Timing {
  double snap = 0, lines = 0, regions = 0, fine = 0, context = 0;
  int frames = 0;
};
inline Timing& timing() {
  static Timing t;
  return t;
}
inline double nowMs() { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

struct Result {
  bool found = false;
  std::vector<double> corners;  // 8 numbers, normalized 0..1 (TL, TR, BR, BL)
  double score = 0;
  /** 0 = found by the edge search, 1 = only by following the previous outline, 2 = corner model. */
  int source = 0;
  int smallW = 0, smallH = 0;
};

class Finder {
public:
  /** Loads the models (either may be missing). Returns true if at least the point model loaded. */
  /**
   * Loads the model files (seconds on a slow phone). Safe while frames are being detected: a
   * model joins in only once it is whole. Follow with startModels() under the detection lock.
   */
  bool loadModelFiles(const std::string& pointPath, const std::string& heatPath, int threads = 2) {
    bool p = !pointPath.empty() && point_.load(pointPath, threads);
    bool h = !heatPath.empty() && heat_.load(heatPath, threads);
    return p || h;
  }

  /** Starts the worker threads for the loaded models. Call where detectFrame cannot run at the same time. */
  bool startModels() {
    if (point_.ready() && !worker_) worker_ = std::make_unique<ModelWorker>(point_, false);
    if (heat_.ready() && !heatWorker_) heatWorker_ = std::make_unique<ModelWorker>(heat_, true);
    modelReady_ = worker_ || heatWorker_;
    return modelReady_;
  }

  bool loadModels(const std::string& pointPath, const std::string& heatPath, int threads = 2) {
    loadModelFiles(pointPath, heatPath, threads);
    return startModels();
  }

  bool pointReady() const { return point_.ready(); }
  bool heatReady() const { return heat_.ready(); }

  /** Live: a YUV 4:2:0 camera frame. `prev` = last frame's corners (8 normalized numbers) or empty. */
  Result detectFrame(const uint8_t* y, size_t yLen, int yStride, const uint8_t* u, size_t uLen, const uint8_t* v, size_t vLen, int uvStride,
                     int uvW, int uvH, int W, int H, int profile, const std::vector<double>& prev) {
    frameSeq_++;
    auto now = std::chrono::steady_clock::now();
    // Where the page was last seen (by either model, or last frame's outline): a crop around it
    // keeps a small card large in the models' eyes.
    Quad known;
    if (worker_) {
      ModelWorker::Output o = worker_->latest();
      if (o.quad.found && frameSeq_ - o.seq < 20) known = o.quad.q;
    }
    if (known.empty() && prev.size() == 8) known = prev;
    // 1. The fast point model: ten times a second while a page is known (more adds little but
    //    battery drain), every third look at the whole frame so a new page anywhere is found.
    //    While nothing is known it runs as often as it can: the whole frame every other look
    //    (a page filling the view is seen at once), the nine windows in between (a small card
    //    anywhere, within about a second).
    auto pointGap = std::chrono::milliseconds(known.empty() ? 40 : 100);
    if (worker_ && worker_->idle() && now - lastPoint_ >= pointGap) {
      lastPoint_ = now;
      Crop crop;
      if (!known.empty()) {
        if (submits_ % 3 != 2) crop = cropAround(known);
      } else {
        const auto& windows = scanWindows();
        uint64_t k = scan_++;
        crop = k % 2 == 0 ? windows[0] : windows[1 + (k / 2) % (windows.size() - 1)];
      }
      yuvToModelInput(y, yLen, yStride, u, uLen, v, vLen, uvStride, uvW, uvH, W, H, crop, worker_->input());
      worker_->submit(crop, frameSeq_);
      submits_++;
    }
    // 2. The exact heatmap model: a few times a second (it takes longer), zoomed in on the page
    //    when one is known, else the whole frame.
    if (heatWorker_ && heatWorker_->idle() && now - lastHeat_ >= std::chrono::milliseconds(250)) {
      Crop crop;
      if (!known.empty()) {
        if (heatSubmits_ % 3 != 2) crop = cropAround(known);
      } else {
        const auto& windows = scanWindows();
        crop = windows[heatScan_++ % windows.size()];
      }
      yuvToModelInput(y, yLen, yStride, u, uLen, v, vLen, uvStride, uvW, uvH, W, H, crop, heatWorker_->input());
      heatWorker_->submit(crop, frameSeq_);
      heatSubmits_++;
      lastHeat_ = now;
    }
    // 3. The newest answers, while fresh.
    std::vector<ModelQuad> models;
    if (heatWorker_) {
      ModelWorker::Output o = heatWorker_->latest();
      if (o.quad.found && now - o.time < std::chrono::milliseconds(1500)) models.push_back(o.quad);
    }
    if (worker_) {
      ModelWorker::Output o = worker_->latest();
      if (o.quad.found && now - o.time < std::chrono::milliseconds(700)) models.push_back(o.quad);
    }
    // 4. Edges on a small copy, refined on the full luma plane.
    int sw, sh;
    auto gray = pagedetector::lumaToGray(y, yLen, W, H, yStride, 320, sw, sh);
    return detectCore(gray, sw, sh, profile, prev, models, y, yLen, W, H, yStride, false);
  }

  /**
   * A still photo (packed RGB or RGBA, `channels` 3 or 4), any size up to ~1600 px: the heatmap
   * model, then the point model, then the edge search; the winner is pinned on the full-size
   * luma. `prev` = the outline seen live at the shutter, or empty.
   */
  Result detectPhoto(const uint8_t* px, int W, int H, int rowStride, int channels, int profile, const std::vector<double>& prev) {
    std::vector<float> input((size_t)3 * MODEL_SIZE * MODEL_SIZE);
    auto runModel = [&](OnnxModel& m, bool heatmap, const Crop& crop) {
      ModelQuad r;
      if (!m.ready()) return r;
      rgbToModelInput(px, W, H, rowStride, channels, crop, input.data());
      try {
        auto out = m.run(input.data());
        r = heatmap ? heatOutput(out, crop) : pointOutput(out, crop);
      } catch (...) {
      }
      return r;
    };
    std::vector<ModelQuad> models;
    ModelQuad heat = runModel(heat_, true, Crop{});
    ModelQuad point = runModel(point_, false, Crop{});
    // Nothing on the whole picture: a small card may still be there. The fast model looks in
    // each window; the most confident answer is checked up close below.
    if (!heat.found && !point.found && point_.ready()) {
      const auto& windows = scanWindows();
      for (size_t i = 1; i < windows.size(); i++) {
        ModelQuad m = runModel(point_, false, windows[i]);
        if (m.found && (!point.found || m.conf > point.conf)) point = m;
      }
    }
    // Small in the picture: look again, zoomed in on it.
    const ModelQuad& best = heat.found ? heat : point;
    if (best.found) {
      Crop crop = cropAround(best.q);
      if (crop.w() < 0.7 || crop.h() < 0.7) {
        ModelQuad hz = runModel(heat_, true, crop);
        if (hz.found && quadOverlap(hz.q, best.q) > 0.3) models.push_back(hz);
        ModelQuad pz = runModel(point_, false, crop);
        if (pz.found && quadOverlap(pz.q, best.q) > 0.3) models.push_back(pz);
      }
    }
    if (heat.found) models.push_back(heat);
    if (point.found) models.push_back(point);
    std::vector<uint8_t> luma((size_t)W * H);
    for (int yy = 0; yy < H; yy++) {
      const uint8_t* row = px + (size_t)yy * rowStride;
      for (int x = 0; x < W; x++) luma[(size_t)yy * W + x] = (uint8_t)((row[x * channels] * 77 + row[x * channels + 1] * 150 + row[x * channels + 2] * 29) >> 8);
    }
    int sw, sh;
    auto gray = pagedetector::lumaToGray(luma.data(), luma.size(), W, H, W, 400, sw, sh);
    return detectCore(gray, sw, sh, profile, prev, models, luma.data(), luma.size(), W, H, W, true);
  }

  /** Same as detectPhoto but with the models' answers already given (for tests). */
  Result detectWithModel(const uint8_t* luma, int W, int H, int profile, const std::vector<double>& prev, const std::vector<ModelQuad>& models,
                         int target = 320, bool thorough = false) {
    int sw, sh;
    auto gray = pagedetector::lumaToGray(luma, (size_t)W * H, W, H, W, target, sw, sh);
    return detectCore(gray, sw, sh, profile, prev, models, luma, (size_t)W * H, W, H, W, thorough);
  }

  /**
   * Where to look when no page is known yet: the whole frame, then nine overlapping half-size
   * windows. A card filling a fifth of the view is invisible to both models on the whole frame
   * (measured on real camera frames) yet clear to them in a window around it.
   */
  static const std::vector<Crop>& scanWindows() {
    static const std::vector<Crop> windows = [] {
      std::vector<Crop> w{Crop{}};
      for (int j = 0; j < 3; j++)
        for (int i = 0; i < 3; i++) w.push_back(Crop{i * 0.25, j * 0.25, i * 0.25 + 0.5, j * 0.25 + 0.5});
      return w;
    }();
    return windows;
  }

  static Crop cropAround(const Quad& q) {
    double minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (int i = 0; i < 4; i++) {
      minX = std::min(minX, q[i * 2]);
      maxX = std::max(maxX, q[i * 2]);
      minY = std::min(minY, q[i * 2 + 1]);
      maxY = std::max(maxY, q[i * 2 + 1]);
    }
    double padX = std::max(0.08, (maxX - minX) * 0.3), padY = std::max(0.08, (maxY - minY) * 0.3);
    Crop c{std::max(0.0, minX - padX), std::max(0.0, minY - padY), std::min(1.0, maxX + padX), std::min(1.0, maxY + padY)};
    if (c.w() < 0.15 || c.h() < 0.15) return Crop{};
    return c;
  }

private:
  Result detectCore(const std::vector<uint8_t>& gray, int sw, int sh, int profile, const std::vector<double>& prev, const std::vector<ModelQuad>& models,
                    const uint8_t* luma, size_t lumaLen, int W, int H, int lumaStride, bool thorough) {
    // The most trusted model answer stands for "the model" below.
    ModelQuad model;
    for (const auto& m : models)
      if (m.found && (!model.found || m.trust() > model.trust())) model = m;
    Result res;
    res.smallW = sw;
    res.smallH = sh;
    if (sw < 32 || sh < 32) return res;
    double mean = 0;
    for (uint8_t v : gray) mean += v;
    mean /= gray.size();
    if (mean < 22 && !model.reliable()) return res;  // lens covered / dark
    Profile P = profileParams(profile);
    Timing& T = timing();
    T.frames++;
    double t0 = nowMs();
    Context c;
    c.init(gray, sw, sh);
    T.context += nowMs() - t0;

    struct Cand {
      Scored s;
      int source;
      double rank;
    };
    std::vector<Cand> cands;
    auto toSmall = [&](const Quad& nq) {
      Quad q(8);
      for (int i = 0; i < 4; i++) {
        q[i * 2] = nq[i * 2] * sw - 0.5;
        q[i * 2 + 1] = nq[i * 2 + 1] * sh - 0.5;
      }
      return q;
    };
    auto continuity = [&](const Quad& q) {
      if (prev.size() != 8) return 1.0;
      double d = 0;
      for (int i = 0; i < 4; i++) d += std::hypot(q[i * 2] / sw - prev[i * 2], q[i * 2 + 1] / sh - prev[i * 2 + 1]) / 4;
      return 1 + 0.15 * std::max(0.0, 1 - d / 0.08);
    };

    // The model's outline, snapped onto the edges.
    Quad modelSmall;
    t0 = nowMs();
    stages.clear();
    debug.clear();
    {
      char b[160];
      for (const auto& m : models) {
        snprintf(b, sizeof b, "model exact=%d conf=%.2f found=%d q=%.3f,%.3f %.3f,%.3f %.3f,%.3f %.3f,%.3f\n", (int)m.exact, m.conf, (int)m.found, m.q[0], m.q[1],
                 m.q[2], m.q[3], m.q[4], m.q[5], m.q[6], m.q[7]);
        debug += b;
      }
    }
    auto toNorm = [&](const Quad& q) {
      std::vector<double> n(8);
      for (int i = 0; i < 4; i++) {
        n[i * 2] = (q[i * 2] + 0.5) / sw;
        n[i * 2 + 1] = (q[i * 2 + 1] + 0.5) / sh;
      }
      return n;
    };
    if (model.found) modelSmall = toSmall(model.q);
    for (const auto& m : models) {
      if (!m.found) continue;
      // A clear heatmap answer is within a percent: the rougher point model adds only noise then.
      if (!m.exact && model.exact && model.reliable()) continue;
      Quad seed = toSmall(m.q);
      if (stages.empty()) stages.push_back(m.q);
      // The model is usually within a few percent (the heatmap model within one): the edge search
      // stays close to its outline.
      bool close = m.exact && m.conf >= 0.5;
      Quad snapped = pagedetector::refineQuad(snapSides(c, seed, close ? 0.03 : 0.06, close ? 0.04 : 0.1), c.edges(), sw, sh);
      if (stages.size() == 1) stages.push_back(toNorm(snapped));
      Scored s = scoreQuad(c, snapped, P, true);
      if (s.score > 0) {
        // The model's say counts with the edges: a page the model sees is rarely a chance alignment.
        cands.push_back({s, 2, s.score * ((close ? 1.3 : 1.1) + 0.3 * m.conf) * continuity(snapped)});
      }
    }
    // Last frame's outline, moved onto this frame's edges.
    if (prev.size() == 8) {
      Quad seed = toSmall(prev);
      Quad snapped = pagedetector::refineQuad(snapSides(c, seed, 0.04, 0.06), c.edges(), sw, sh);
      Scored s = scoreQuad(c, snapped, P, false);
      if (s.score > 0) cands.push_back({s, 1, s.score * continuity(snapped)});
    }
    T.snap += nowMs() - t0;
    double bestQuality = 0;
    for (const auto& k : cands) bestQuality = std::max(bestQuality, k.s.quality * (k.source == 2 ? 1.3 : 1));
    // The full search when nothing clear is known yet (or always, for a photo).
    if (thorough || bestQuality < 0.5) {
      std::vector<Scored> found;
      t0 = nowMs();
      lineCandidates(c, P, found);
      T.lines += nowMs() - t0;
      t0 = nowMs();
      regionCandidates(c, P, found);
      T.regions += nowMs() - t0;
      std::stable_sort(found.begin(), found.end(), [](const Scored& a, const Scored& b) { return b.score < a.score; });
      int kept = 0;
      for (const auto& s : found) {
        if (kept++ >= 4) break;
        Quad snapped = pagedetector::refineQuad(snapSides(c, s.q, 0.06, 0.08), c.edges(), sw, sh);
        Scored r = scoreQuad(c, snapped, P, false);
        if (r.score <= 0) r = s;
        double rank = r.score * continuity(r.q);
        // Agreeing with the model is strong evidence.
        if (model.found && quadOverlap(r.q, modelSmall) > 0.8) rank *= 1.2;
        cands.push_back({r, 0, rank});
      }
    }
    // The less a candidate overlaps a reliable model's outline (a block of text inside the page,
    // a tile next to it, an edge the snap wandered onto), the less it counts.
    if (model.reliable())
      for (auto& k : cands) {
        double insideFrac;
        double ov = quadOverlap(k.s.q, modelSmall, &insideFrac);
        if (ov >= 0.85) continue;
        // A smaller outline inside the model's is a block of the page (text, a photo); an outline
        // reaching beyond it is a real disagreement, where the edges have the say.
        k.rank *= insideFrac > 0.9 ? 0.4 + 0.6 * ov : 0.85;
      }
    for (const auto& k : cands) {
      char b[200];
      snprintf(b, sizeof b, "cand src=%d rank=%.3f score=%.3f quality=%.3f sup=%.2f worst=%.2f con=%.2f q=%.0f,%.0f %.0f,%.0f %.0f,%.0f %.0f,%.0f\n", k.source, k.rank,
               k.s.score, k.s.quality, k.s.support, k.s.worst, k.s.contrast, k.s.q[0], k.s.q[1], k.s.q[2], k.s.q[3], k.s.q[4], k.s.q[5], k.s.q[6], k.s.q[7]);
      debug += b;
    }
    const Cand* best = nullptr;
    for (const auto& k : cands)
      if (!best || k.rank > best->rank) best = &k;

    Quad chosen;
    double score = 0;
    int source = 0;
    // A model-backed outline is accepted on its edges' quality: a small card's area-weighted
    // score stays low even when every side sits on a crisp edge.
    bool accepted = best && (best->rank >= 0.3 || (best->source == 2 && best->s.quality >= 0.45));
    if (accepted) {
      chosen = best->s.q;
      score = std::min(1.0, std::max(best->s.score + (best->source == 2 ? 0.25 : 0), best->source == 2 ? 0.8 * best->s.quality : 0.0));
      source = best->source;
    } else if (model.reliable() && model.exact) {
      // Confident heatmap model, no usable edges (very low contrast, strong blur): show its
      // outline as is. (The point model's rougher outline needs the edges' confirmation.)
      Quad q = modelSmall;
      Profile loose{P.minArea * 0.6, 0.995, 1.0, 14, 0};
      if (convex(q) && pagedetector::polyArea(q) / (sw * sh) >= loose.minArea) {
        double ang[4];
        pagedetector::angles(q, ang);
        bool ok = true;
        for (double a : ang) ok = ok && a > 35 && a < 145;
        if (ok && gridSides(c, q) >= 2) ok = false;
        if (ok && squareForCard(c, q, P)) ok = false;
        if (ok) {
          chosen = q;
          score = model.exact ? 0.6 : 0.45;
          source = 2;
        }
      }
    }
    {
      char b[120];
      snprintf(b, sizeof b, "chosen=%d source=%d score=%.2f modelReliable=%d\n", (int)!chosen.empty(), source, score, (int)model.reliable());
      debug += b;
    }
    if (chosen.empty()) return res;
    // The top sheet of a stack rather than the stack.
    bool sheet = false;
    {
      Quad t = topSheet(c, chosen, P, debug);
      if (t != chosen) {
        sheet = true;
        chosen = t;
      }
    }

    // Corners pinned on the full-size luma plane (sub-pixel).
    std::vector<double> nq(8);
    for (int i = 0; i < 4; i++) {
      nq[i * 2] = (chosen[i * 2] + 0.5) / sw;
      nq[i * 2 + 1] = (chosen[i * 2 + 1] + 0.5) / sh;
    }
    t0 = nowMs();
    std::vector<double> fine = nq;
    if (luma) {
      // Twice: the first pass can only move a side a little (it must stay near the coarse
      // line), the second pass starts from the better line.
      // An outline the small edge map could not confirm (shown on the model's say) is only
      // allowed small corrections, so a wrong line nearby cannot pull it off the page.
      // A side moved onto the top sheet of a stack must not be pulled back to the stack's edge.
      double maxMove = accepted && !sheet ? 0.035 : 0.015;
      fine = refineFullRes(luma, lumaLen, W, H, lumaStride, fine, maxMove, !sheet);
      stages.push_back(fine);
      fine = refineFullRes(luma, lumaLen, W, H, lumaStride, fine, maxMove, !sheet);
      stages.push_back(fine);
    }
    for (double& v : fine) v = std::min(1.0, std::max(0.0, v));
    T.fine += nowMs() - t0;
    res.found = true;
    res.corners = fine;
    res.score = score;
    res.source = source;
    return res;
  }

public:
  /** For tests: the outline after each stage of the last detection (normalized): model input, snapped, fine 1, fine 2. */
  std::vector<std::vector<double>> stages;
  /** Diagnostics of the last detectCore (tests): what the models said and how candidates ranked. */
  std::string debug;

private:
  OnnxModel point_, heat_;
  std::unique_ptr<ModelWorker> worker_, heatWorker_;
  std::atomic<bool> modelReady_{false};
  uint64_t frameSeq_ = 0, submits_ = 0, heatSubmits_ = 0, scan_ = 0, heatScan_ = 0;
  std::chrono::steady_clock::time_point lastHeat_, lastPoint_;
};

} // namespace pagefinder
