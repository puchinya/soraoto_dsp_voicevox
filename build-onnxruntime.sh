#!/usr/bin/env bash
# Builds ONNX Runtime as a side module of Emscripten: build/libvoicevox_onnxruntime.so
# The settings follow https://github.com/VOICEVOX/onnxruntime-builder/pull/131 (MIT).
set -euo pipefail
cd "$(dirname "$0")"
VERSION=v1.23.2 COMMIT=${ONNXRUNTIME_COMMIT:-a83fc4d58cb48eb68890dd689f94f28288cf2278}
root=$PWD
mkdir -p build
if [ ! -d build/onnxruntime ]; then
  git clone --quiet --depth 1 --branch "$VERSION" --recurse-submodules --shallow-submodules https://github.com/microsoft/onnxruntime build/onnxruntime
  [ "$(git -C build/onnxruntime rev-parse HEAD)" = "$COMMIT" ] || { echo "the tag $VERSION is at another commit: $(git -C build/onnxruntime rev-parse HEAD)" >&2; exit 1; }
  git -C build/onnxruntime apply "$root/patches/onnxruntime-em-asm.patch" "$root/patches/onnxruntime-same-numbers.patch"
fi
cd build/onnxruntime
# Rust always links wasm32-unknown-emscripten with these exceptions.
export EMCC_CFLAGS='-fwasm-exceptions -fPIC -pthread'
python3 tools/ci_build/build.py --build_dir build --config Release --update --build --parallel \
  --build_wasm_static_lib --emsdk_version 4.0.8 --enable_wasm_simd --enable_wasm_threads \
  --disable_wasm_exception_catching --disable_rtti --skip_tests --cmake_extra_defines CMAKE_POSITION_INDEPENDENT_CODE=ON
source cmake/external/emsdk/emsdk_env.sh
emcc -O3 -msimd128 -sSIDE_MODULE=2 -sEXPORTED_FUNCTIONS=_OrtGetApiBase build/Release/libonnxruntime_webassembly.a -o "$root/build/libvoicevox_onnxruntime.so"
cp LICENSE "$root/build/LICENSE.onnxruntime.txt"
cp ThirdPartyNotices.txt "$root/build/ThirdPartyNotices.onnxruntime.txt"
