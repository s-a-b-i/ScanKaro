#pragma once

#include "HybridPageDetectorSpec.hpp"
#include "PageFinder.hpp"
#include <NitroModules/Promise.hpp>
#include <cstdio>
#include <mutex>
#include <string>
#include <vector>
#ifdef __ANDROID__
#include <android/log.h>
#include <unistd.h>
#endif

namespace margelo::nitro::pagedetector {

/**
 * The page finder behind `PageDetector` (see src/specs/PageDetector.nitro.ts). One finder per
 * object: its corner models and their worker threads live as long as the object. Frame and
 * photo detection share one lock: a photo (~1 s) simply holds the next camera frame back.
 *
 * Tuning aid (Android): while the folder below exists, every 12th camera frame's planes and
 * the finder's diagnostics are written into it, to be pulled with adb and replayed offline:
 *   adb shell mkdir -p /sdcard/Android/data/com.bytegens.ScanKaro/cache/page-finder
 *   adb pull /sdcard/Android/data/com.bytegens.ScanKaro/cache/page-finder
 * Each `<n>.yuv` starts with one text line "W H yStride uvStride uvW uvH yLen uLen vLen", then
 * the Y, U and V bytes; `<n>.txt` holds the result and the candidate ranking.
 */
class HybridPageDetector : public HybridPageDetectorSpec {
public:
  HybridPageDetector() : HybridObject(TAG) {}

  std::shared_ptr<Promise<bool>> loadModels(const std::string& pointPath, const std::string& heatPath) override {
    return Promise<bool>::async([this, pointPath, heatPath]() {
      // The files load (seconds on a slow phone) without the lock, so the camera keeps finding
      // pages by their edges meanwhile; the models join in once loaded.
      finder_.loadModelFiles(pointPath, heatPath, 2);
      std::lock_guard<std::mutex> lock(mutex_);
      return finder_.startModels();
    });
  }

  bool isReady() override { return finder_.pointReady() || finder_.heatReady(); }

  std::vector<double> detectFrame(const std::shared_ptr<ArrayBuffer>& y, const std::shared_ptr<ArrayBuffer>& u, const std::shared_ptr<ArrayBuffer>& v,
                                  double width, double height, double yStride, double uvStride, double uvWidth, double uvHeight, double profile,
                                  const std::vector<double>& previous) override {
    std::lock_guard<std::mutex> lock(mutex_);
    pagefinder::Result r = finder_.detectFrame(y->data(), y->size(), (int)yStride, u->data(), u->size(), v->data(), v->size(), (int)uvStride,
                                               (int)uvWidth, (int)uvHeight, (int)width, (int)height, (int)profile, previous);
    std::vector<double> out = pack(r);
#ifdef __ANDROID__
    dumpFrame(y, u, v, (int)width, (int)height, (int)yStride, (int)uvStride, (int)uvWidth, (int)uvHeight, (int)profile, out);
#endif
    return out;
  }

  std::shared_ptr<Promise<std::vector<double>>> detectPhoto(const std::shared_ptr<ArrayBuffer>& rgba, double width, double height, double rowStride,
                                                            double profile, const std::vector<double>& previous) override {
    // The pixels are copied now: a JS buffer may not be touched from another thread.
    auto pixels = std::make_shared<std::vector<uint8_t>>(rgba->data(), rgba->data() + rgba->size());
    int W = (int)width, H = (int)height, stride = (int)rowStride, prof = (int)profile;
    std::vector<double> prev = previous;
    return Promise<std::vector<double>>::async([this, pixels, W, H, stride, prof, prev]() {
      std::lock_guard<std::mutex> lock(mutex_);
      if (pixels->size() < (size_t)stride * (H - 1) + (size_t)W * 4) return std::vector<double>{(double)W, (double)H};
      pagefinder::Result r = finder_.detectPhoto(pixels->data(), W, H, stride, 4, prof, prev);
      return pack(r);
    });
  }

private:
  static std::vector<double> pack(const pagefinder::Result& r) {
    std::vector<double> out{(double)r.smallW, (double)r.smallH};
    if (!r.found || r.corners.size() != 8) return out;
    out.insert(out.end(), r.corners.begin(), r.corners.end());
    out.push_back(r.score);
    out.push_back(r.source);
    return out;
  }

#ifdef __ANDROID__
  static constexpr const char* DUMP_DIR = "/storage/emulated/0/Android/data/com.bytegens.ScanKaro/cache/page-finder";

  void dumpFrame(const std::shared_ptr<ArrayBuffer>& y, const std::shared_ptr<ArrayBuffer>& u, const std::shared_ptr<ArrayBuffer>& v, int W, int H,
                 int yStride, int uvStride, int uvW, int uvH, int profile, const std::vector<double>& out) {
    frames_++;
    if (frames_ % 60 == 1) dumpOn_ = access(DUMP_DIR, W_OK) == 0;  // the folder is the switch
    if (!dumpOn_ || frames_ % 12 != 0) return;
    std::string base = std::string(DUMP_DIR) + "/" + std::to_string(dumped_++);
    if (FILE* f = fopen((base + ".yuv").c_str(), "wb")) {
      fprintf(f, "%d %d %d %d %d %d %zu %zu %zu\n", W, H, yStride, uvStride, uvW, uvH, y->size(), u->size(), v->size());
      fwrite(y->data(), 1, y->size(), f);
      fwrite(u->data(), 1, u->size(), f);
      fwrite(v->data(), 1, v->size(), f);
      fclose(f);
    }
    std::string text = "profile " + std::to_string(profile) + "\nresult";
    for (double d : out) text += " " + std::to_string(d);
    text += "\n" + finder_.debug;
    if (FILE* f = fopen((base + ".txt").c_str(), "w")) {
      fputs(text.c_str(), f);
      fclose(f);
    }
    __android_log_print(ANDROID_LOG_INFO, "PageFinder", "frame %llu: %s", (unsigned long long)frames_, text.c_str());
  }

  unsigned long long frames_ = 0, dumped_ = 0;
  bool dumpOn_ = false;
#endif

  std::mutex mutex_;
  pagefinder::Finder finder_;
};

} // namespace margelo::nitro::pagedetector
