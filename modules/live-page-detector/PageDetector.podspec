require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "PageDetector"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/s-a-b-i/ScanKaro"
  s.license      = "MIT"
  s.authors      = "ScanKaro"

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/s-a-b-i/ScanKaro.git", :tag => "#{s.version}" }

  s.source_files = ["cpp/**/*.{hpp,cpp}"]

  load 'nitrogen/generated/ios/PageDetector+autolinking.rb'
  add_nitrogen_files(s)

  # ONNX Runtime (the corner models' engine).
  s.dependency "onnxruntime-c"

  s.pod_target_xcconfig = {
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
    "GCC_OPTIMIZATION_LEVEL" => "3",
  }

  install_modules_dependencies(s)
end
