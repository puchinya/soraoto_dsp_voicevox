#!/usr/bin/env bash
# Builds VOICEVOX CORE with the functions of native/main.rs: build/out/voicevox.{js,wasm}, and the sample voice for tests.
# It needs build/libvoicevox_onnxruntime.so, Emscripten 4.0.8 and the toolchain below.
# The source is the open pull request https://github.com/VOICEVOX/voicevox_core/pull/1447 (MIT).
set -euo pipefail
cd "$(dirname "$0")"
COMMIT=f1c9685a3b0d4f47c0519c568a3df27161eeebc4 TOOLCHAIN=nightly-2026-12-20
root=$PWD core=$PWD/build/voicevox_core out=$PWD/build/out
if [ ! -d "$core" ]; then
  git init --quiet "$core"
  git -C "$core" fetch --quiet --depth 1 https://github.com/yamachu/voicevox_core "$COMMIT"
  git -C "$core" checkout --quiet FETCH_HEAD
  git -C "$core" apply "$root/patches/core-threads.patch"
fi
# Our functions take the place of those of the example, so that the lock file of upstream holds.
cp native/main.rs "$core/crates/voicevox_core_wasm/src/main.rs"

export CARGO_TARGET_WASM32_UNKNOWN_EMSCRIPTEN_LINKER=emcc
export CFLAGS_wasm32_unknown_emscripten="-fPIC -pthread" CXXFLAGS_wasm32_unknown_emscripten="-fPIC -pthread"
# The profile of upstream is for size.
export CARGO_PROFILE_C_API_OPT_LEVEL=3
functions=_main,_malloc,_free,_vv_start,_vv_load,_vv_query,_vv_f0,_vv_volume,_vv_sing,_vv_result,_vv_result_length
flags="-C target-feature=+simd128,+atomics,+bulk-memory"
for a in -pthread -sPTHREAD_POOL_SIZE=Module.pthreadPoolSize -sMAIN_MODULE=2 "$root/build/libvoicevox_onnxruntime.so" -sAUTOLOAD_DYLIBS=0 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sMAXIMUM_MEMORY=4294967296 -sSTACK_SIZE=8388608 \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createVoicevox -sENVIRONMENT=web,worker \
  -sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,ccall "-sEXPORTED_FUNCTIONS=$functions"; do flags="$flags -C link-arg=$a"; done
export CARGO_TARGET_WASM32_UNKNOWN_EMSCRIPTEN_RUSTFLAGS="$flags"
(cd "$core" && cargo "+$TOOLCHAIN" build --locked -Zbuild-std --package voicevox_core_wasm --bin wasm_browser_api_example --target wasm32-unknown-emscripten --profile c-api)

rm -rf "$out"; mkdir -p "$out"
made=$core/target/wasm32-unknown-emscripten/c-api
cp "$made/wasm_browser_api_example.wasm" "$out/voicevox.wasm"
# The threads load this file again by its name.
sed 's/wasm_browser_api_example/voicevox/g' "$made/wasm_browser_api_example.js" > "$out/voicevox.js"
cp build/libvoicevox_onnxruntime.so build/*.onnxruntime.txt "$out/"
cp "$core/LICENSE" "$out/LICENSE.voicevox_core.txt"
(cd "$core" && cargo "+$TOOLCHAIN" tree --locked -p voicevox_core_wasm --target wasm32-unknown-emscripten -e normal --prefix none -f '{p} {l}' | sed 's/ (\*)$//' | sort -u) > "$out/crates.txt"
python3 -I sample.py "$core/model/sample.vvm" "$out/sample.vvm"
ls -l "$out"
