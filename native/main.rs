//! What the renderer calls: singing with VOICEVOX CORE.
//!
//! Text goes in as UTF-8 with a final NUL, files as paths in the file system of Emscripten.
//! Every function gives 0, or 1 when it failed. What it made, or the reason, is at `vv_result` until the next call.

use std::{
    ffi::{CStr, c_char},
    sync::{Mutex, OnceLock},
};

use anyhow::{Context as _, Result};
use voicevox_core::{
    AccelerationMode, FrameAudioQuery, OnExistingVoiceModelId, Score, StyleId,
    blocking::{Onnxruntime, Synthesizer, VoiceModelFile},
};

static CORE: OnceLock<Synthesizer<()>> = OnceLock::new();
static RESULT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

/// Loads ONNX Runtime from `library`. `threads` is how many compute, with the one that calls.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn vv_start(library: *const c_char, threads: u16) -> i32 {
    run(|| {
        // SAFETY: no other thread of this module runs yet.
        unsafe { std::env::set_var("SORAOTO_THREADS", threads.max(1).to_string()) };
        let onnxruntime = Onnxruntime::load_once().filename(unsafe { text(library) }?).perform()?;
        let core = Synthesizer::builder(onnxruntime)
            .acceleration_mode(AccelerationMode::Cpu)
            .cpu_num_threads(threads.max(1))
            .build()?;
        CORE.set(core).ok().context("started twice")?;
        Ok(vec![])
    })
}

/// Loads a voice and gives its characters and styles as JSON. The file is not needed afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn vv_load(voice: *const c_char) -> i32 {
    run(|| {
        let voice = VoiceModelFile::open(unsafe { text(voice) }?)?;
        core()?.load_voice_model(&voice).on_existing(OnExistingVoiceModelId::Skip).perform()?;
        Ok(serde_json::to_vec(voice.metas())?)
    })
}

/// The pitch, the loudness and the lengths of the phonemes for a score, as JSON.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn vv_query(score: *const c_char, teacher: u32) -> i32 {
    run(|| Ok(serde_json::to_vec(&core()?.create_sing_frame_audio_query(&serde_json::from_str::<Score>(unsafe { text(score) }?)?, StyleId::new(teacher))?)?))
}

/// The pitch again, for lengths of phonemes that were changed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn vv_f0(score: *const c_char, query: *const c_char, teacher: u32) -> i32 {
    run(|| {
        let score = serde_json::from_str::<Score>(unsafe { text(score) }?)?;
        let query = serde_json::from_str::<FrameAudioQuery>(unsafe { text(query) }?)?;
        Ok(serde_json::to_vec(&core()?.create_sing_frame_f0(&score, &query, StyleId::new(teacher))?)?)
    })
}

/// The loudness again, for a pitch that was changed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn vv_volume(score: *const c_char, query: *const c_char, teacher: u32) -> i32 {
    run(|| {
        let score = serde_json::from_str::<Score>(unsafe { text(score) }?)?;
        let query = serde_json::from_str::<FrameAudioQuery>(unsafe { text(query) }?)?;
        Ok(serde_json::to_vec(&core()?.create_sing_frame_volume(&score, &query, StyleId::new(teacher))?)?)
    })
}

/// The sound as a WAV file.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn vv_sing(query: *const c_char, singer: u32) -> i32 {
    run(|| Ok(core()?.frame_synthesis(&serde_json::from_str::<FrameAudioQuery>(unsafe { text(query) }?)?, StyleId::new(singer)).perform()?))
}

#[unsafe(no_mangle)]
pub extern "C" fn vv_result() -> *const u8 {
    RESULT.lock().unwrap().as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn vv_result_length() -> usize {
    RESULT.lock().unwrap().len()
}

fn run(f: impl FnOnce() -> Result<Vec<u8>>) -> i32 {
    let (code, result) = match f() {
        Ok(made) => (0, made),
        Err(e) => (1, format!("{e:#}").into_bytes()),
    };
    *RESULT.lock().unwrap() = result;
    code
}

fn core() -> Result<&'static Synthesizer<()>> {
    CORE.get().context("vv_start was not called")
}

/// # Safety
///
/// `p` is null or points to text with a final NUL.
unsafe fn text<'a>(p: *const c_char) -> Result<&'a str> {
    anyhow::ensure!(!p.is_null(), "an argument is null");
    Ok(unsafe { CStr::from_ptr(p) }.to_str()?)
}

fn main() {}
