project(PageDetector)
cmake_minimum_required(VERSION 3.9.0)

set (PACKAGE_NAME PageDetector)
set (CMAKE_VERBOSE_MAKEFILE ON)
set (CMAKE_CXX_STANDARD 20)

# ONNX Runtime (the corner models' engine), unpacked from its Android AAR by build.gradle.
set (build_DIR ${CMAKE_SOURCE_DIR}/build)
file (GLOB libonnxruntime_DIR "${build_DIR}/onnxruntime-jni/jni/${ANDROID_ABI}")
file (GLOB libonnxruntime_include_DIRS "${build_DIR}/onnxruntime-headers/headers")

add_library(${PACKAGE_NAME} SHARED
        src/main/cpp/cpp-adapter.cpp
)

add_library(onnxruntime SHARED IMPORTED)
set_target_properties(onnxruntime PROPERTIES
        IMPORTED_LOCATION "${libonnxruntime_DIR}/libonnxruntime.so"
)

# Nitrogen-generated bindings
include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/PageDetector+autolinking.cmake)

include_directories(
        "src/main/cpp"
        "../cpp"
        "${libonnxruntime_include_DIRS}"
)

find_library(LOG_LIB log)

target_link_libraries(
        ${PACKAGE_NAME}
        ${LOG_LIB}
        android
        onnxruntime
)

# 16 KB page alignment (Android 15+ devices with 16 KB pages).
target_link_options(${PACKAGE_NAME} PRIVATE
        "-Wl,-z,max-page-size=16384"
        "-Wl,-z,common-page-size=16384"
)
