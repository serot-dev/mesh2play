// Mesh2Play — developed by Serot.Dev — MIT License
//! C ABI for engines (Unity/C#, Unreal/C++, Godot/GDExtension or C#).
//!
//! Conventions:
//! - Strings in and out are UTF-8, NUL-terminated. JSON is passed as text.
//! - Every returned `char*` must be released with [`m2p_string_free`].
//! - On error, functions return NULL (or -1/0) and [`m2p_last_error`] describes it.
//! - Handles (`M2pRng*`, `M2pAttemptChain*`) are released with their `_free` function.
//! - Not thread-safe per handle; distinct handles can be used from different threads.

#![allow(clippy::missing_safety_doc)]

use crate::{delta::DeltaCodec, offline::AttemptChain, receipt, rng::Rng, rng::SeedPart, sectors::SectorGrid};
use serde_json::Value;
use std::cell::RefCell;
use std::ffi::{c_char, CStr, CString};

thread_local! { static LAST_ERROR: RefCell<Option<CString>> = const { RefCell::new(None) }; }

fn set_error(msg: impl Into<String>) {
    LAST_ERROR.with(|e| *e.borrow_mut() = CString::new(msg.into().replace('\0', " ")).ok());
}

fn out(s: String) -> *mut c_char {
    CString::new(s).map(CString::into_raw).unwrap_or(std::ptr::null_mut())
}

unsafe fn text<'a>(p: *const c_char) -> Option<&'a str> {
    if p.is_null() {
        set_error("null string argument");
        return None;
    }
    CStr::from_ptr(p).to_str().map_err(|_| set_error("invalid UTF-8")).ok()
}

unsafe fn json_arg(p: *const c_char) -> Option<Value> {
    serde_json::from_str(text(p)?).map_err(|e| set_error(format!("invalid JSON: {e}"))).ok()
}

fn seed_parts(v: &Value) -> Option<Vec<SeedPart<'_>>> {
    let arr = v.as_array().or_else(|| {
        set_error("expected a JSON array of strings/numbers");
        None
    })?;
    arr.iter()
        .map(|x| match x {
            Value::String(s) => Some(SeedPart::Str(s)),
            Value::Number(n) => n.as_f64().map(SeedPart::Num),
            _ => {
                set_error("seed parts must be strings or numbers");
                None
            }
        })
        .collect()
}

fn ok<T, E: std::fmt::Display>(r: Result<T, E>) -> Option<T> {
    r.map_err(|e| set_error(e.to_string())).ok()
}

/// Last error message of this thread (owned by the library; do not free). NULL if none.
#[no_mangle]
pub extern "C" fn m2p_last_error() -> *const c_char {
    LAST_ERROR.with(|e| e.borrow().as_ref().map(|c| c.as_ptr()).unwrap_or(std::ptr::null()))
}

/// Frees a string returned by this library.
#[no_mangle]
pub unsafe extern "C" fn m2p_string_free(s: *mut c_char) {
    if !s.is_null() {
        drop(CString::from_raw(s));
    }
}

/// Library version, e.g. "0.3.0" (static; do not free).
#[no_mangle]
pub extern "C" fn m2p_version() -> *const c_char {
    concat!(env!("CARGO_PKG_VERSION"), "\0").as_ptr() as *const c_char
}

// ----------------------------------------------------------------- RNG

pub struct M2pRng(Rng);

#[no_mangle]
pub extern "C" fn m2p_rng_new(seed: u32) -> *mut M2pRng {
    Box::into_raw(Box::new(M2pRng(Rng::new(seed))))
}

/// `seedFrom(...parts)` with parts given as a JSON array, e.g. `["boss", 7]`. Returns 0 and sets an error on bad input.
#[no_mangle]
pub unsafe extern "C" fn m2p_seed_from(parts_json: *const c_char) -> u32 {
    json_arg(parts_json).and_then(|v| seed_parts(&v).map(|p| crate::seed_from(&p))).unwrap_or(0)
}

/// Generator for a hub-sealed loot seed (`sealedRng(seed, ...labels)`); labels as JSON array (may be NULL).
#[no_mangle]
pub unsafe extern "C" fn m2p_sealed_rng(seed_hex: *const c_char, labels_json: *const c_char) -> *mut M2pRng {
    let Some(seed) = text(seed_hex) else { return std::ptr::null_mut() };
    let labels = if labels_json.is_null() { Value::Array(vec![]) } else {
        match json_arg(labels_json) { Some(v) => v, None => return std::ptr::null_mut() }
    };
    let Some(parts) = seed_parts(&labels) else { return std::ptr::null_mut() };
    ok(crate::sealed_rng(seed, &parts)).map(|r| Box::into_raw(Box::new(M2pRng(r)))).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub unsafe extern "C" fn m2p_rng_free(r: *mut M2pRng) {
    if !r.is_null() {
        drop(Box::from_raw(r));
    }
}

#[no_mangle]
pub unsafe extern "C" fn m2p_rng_next(r: *mut M2pRng) -> u32 {
    if r.is_null() {
        set_error("null argument");
        return 0;
    }
    (*r).0.next_u32()
}

/// Integer in [min, max] (inclusive; at most 2^32 values).
#[no_mangle]
pub unsafe extern "C" fn m2p_rng_int(r: *mut M2pRng, min: i64, max: i64) -> i64 {
    if r.is_null() {
        set_error("null argument");
        return min;
    }
    // In i128: `max - min` overflows i64 for extreme bounds (and wraps silently in release builds).
    if (max as i128 - min as i128).unsigned_abs() >= 1u128 << 32 {
        set_error("range larger than 2^32");
        return min;
    }
    (*r).0.int(min, max)
}

/// 1 with probability bp/10000, else 0.
#[no_mangle]
pub unsafe extern "C" fn m2p_rng_chance(r: *mut M2pRng, bp: u32) -> i32 {
    if r.is_null() {
        set_error("null argument");
        return 0;
    }
    (*r).0.chance(bp) as i32
}

/// Writes the 4-word state (for snapshots) into `out[4]`.
#[no_mangle]
pub unsafe extern "C" fn m2p_rng_get_state(r: *const M2pRng, out: *mut u32) {
    if r.is_null() || out.is_null() {
        set_error("null argument");
        return;
    }
    std::ptr::copy_nonoverlapping((*r).0.state().as_ptr(), out, 4);
}

#[no_mangle]
pub unsafe extern "C" fn m2p_rng_set_state(r: *mut M2pRng, state: *const u32) {
    if r.is_null() || state.is_null() {
        set_error("null argument");
        return;
    }
    let mut s = [0u32; 4];
    std::ptr::copy_nonoverlapping(state, s.as_mut_ptr(), 4);
    (*r).0 = Rng::from_state(s);
}

// ------------------------------------------------------- JSON & hashing

#[no_mangle]
pub unsafe extern "C" fn m2p_canonical_json(json: *const c_char) -> *mut c_char {
    json_arg(json).and_then(|v| ok(crate::canonical_json(&v))).map(out).unwrap_or(std::ptr::null_mut())
}

/// SHA-256 (hex) of the canonical JSON (`hashValue`).
#[no_mangle]
pub unsafe extern "C" fn m2p_hash_value(json: *const c_char) -> *mut c_char {
    json_arg(json).and_then(|v| ok(crate::hash_value(&v))).map(out).unwrap_or(std::ptr::null_mut())
}

/// 32-bit state fingerprint (`hashState`). Returns 0 and sets an error on bad input.
#[no_mangle]
pub unsafe extern "C" fn m2p_hash_state(json: *const c_char) -> u32 {
    json_arg(json).and_then(|v| ok(crate::hash_state(&v))).unwrap_or(0)
}

// ------------------------------------------------------------- crypto

/// `{"publicKey":"…","secretKey":"…"}` from OS randomness. Keep the secret key on the device.
#[no_mangle]
pub extern "C" fn m2p_generate_key_pair() -> *mut c_char {
    let k = crate::generate_key_pair();
    out(serde_json::json!({ "publicKey": k.public_key, "secretKey": k.secret_key }).to_string())
}

#[no_mangle]
pub unsafe extern "C" fn m2p_public_key_of(secret_hex: *const c_char) -> *mut c_char {
    text(secret_hex).and_then(|s| ok(crate::public_key_of(s))).map(out).unwrap_or(std::ptr::null_mut())
}

/// Ed25519 signature (hex) of the canonical JSON of `json` (`signValue`).
#[no_mangle]
pub unsafe extern "C" fn m2p_sign_value(secret_hex: *const c_char, json: *const c_char) -> *mut c_char {
    let (Some(sk), Some(v)) = (text(secret_hex), json_arg(json)) else { return std::ptr::null_mut() };
    ok(crate::sign_value(sk, &v)).map(out).unwrap_or(std::ptr::null_mut())
}

/// 1 if valid, 0 otherwise (strict RFC 8032).
#[no_mangle]
pub unsafe extern "C" fn m2p_verify_value(public_hex: *const c_char, json: *const c_char, sig_hex: *const c_char) -> i32 {
    let (Some(pk), Some(v), Some(sig)) = (text(public_hex), json_arg(json), text(sig_hex)) else { return 0 };
    crate::verify_value(pk, &v, sig) as i32
}

// ------------------------------------------------------------ receipts

#[no_mangle]
pub unsafe extern "C" fn m2p_receipt_id(receipt_json: *const c_char) -> *mut c_char {
    json_arg(receipt_json).and_then(|v| ok(receipt::receipt_id(&v))).map(out).unwrap_or(std::ptr::null_mut())
}

unsafe fn array_arg(p: *const c_char) -> Option<Vec<Value>> {
    match json_arg(p)? {
        Value::Array(a) => Some(a),
        _ => {
            set_error("expected a JSON array");
            None
        }
    }
}

/// Merkle root (hex) of a JSON array of values (`new MerkleTree(values).root`).
#[no_mangle]
pub unsafe extern "C" fn m2p_merkle_root(values_json: *const c_char) -> *mut c_char {
    array_arg(values_json).and_then(|a| ok(receipt::merkle_root(&a))).map(out).unwrap_or(std::ptr::null_mut())
}

/// Batch header JSON for an array of receipts (`batchHeader`).
#[no_mangle]
pub unsafe extern "C" fn m2p_batch_header(receipts_json: *const c_char) -> *mut c_char {
    array_arg(receipts_json).and_then(|a| ok(receipt::batch_header(&a))).map(|v| out(v.to_string())).unwrap_or(std::ptr::null_mut())
}

/// `{"node":…,"sig":…}` — one signature for a batch of receipts (`signBatch`).
#[no_mangle]
pub unsafe extern "C" fn m2p_sign_batch(secret_hex: *const c_char, node_hex: *const c_char, receipts_json: *const c_char) -> *mut c_char {
    let (Some(sk), Some(node), Some(a)) = (text(secret_hex), text(node_hex), array_arg(receipts_json)) else { return std::ptr::null_mut() };
    ok(receipt::sign_batch(sk, node, &a)).map(|v| out(v.to_string())).unwrap_or(std::ptr::null_mut())
}

// ------------------------------------------------------- attempt chain

pub struct M2pAttemptChain(AttemptChain);

#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_new(checkpoint: *const c_char) -> *mut M2pAttemptChain {
    text(checkpoint).map(|c| Box::into_raw(Box::new(M2pAttemptChain(AttemptChain::new(c))))).unwrap_or(std::ptr::null_mut())
}

/// Restores a stored log (`{checkpoint, entries}`); NULL if any link was altered.
#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_from_json(log_json: *const c_char) -> *mut M2pAttemptChain {
    json_arg(log_json)
        .and_then(|v| ok(AttemptChain::from_json(&v)))
        .map(|c| Box::into_raw(Box::new(M2pAttemptChain(c))))
        .unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_free(c: *mut M2pAttemptChain) {
    if !c.is_null() {
        drop(Box::from_raw(c));
    }
}

/// Appends an action (JSON); `state_hash` may be NULL. Returns the new head.
#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_append(c: *mut M2pAttemptChain, tick: i64, action_json: *const c_char, state_hash: *const c_char) -> *mut c_char {
    if c.is_null() {
        set_error("null argument");
        return std::ptr::null_mut();
    }
    let Some(action) = json_arg(action_json) else { return std::ptr::null_mut() };
    let state = if state_hash.is_null() { None } else { text(state_hash) };
    ok((*c).0.append(tick, action, state)).map(out).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_head(c: *const M2pAttemptChain) -> *mut c_char {
    if c.is_null() {
        set_error("null argument");
        return std::ptr::null_mut();
    }
    out((*c).0.head().to_string())
}

/// `{checkpoint, entries}` — store it locally.
#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_to_json(c: *const M2pAttemptChain) -> *mut c_char {
    if c.is_null() {
        set_error("null argument");
        return std::ptr::null_mut();
    }
    out((*c).0.to_json().to_string())
}

/// Body for `POST /v1/offline/sync`.
#[no_mangle]
pub unsafe extern "C" fn m2p_attempt_sync_request(c: *const M2pAttemptChain) -> *mut c_char {
    if c.is_null() {
        set_error("null argument");
        return std::ptr::null_mut();
    }
    out((*c).0.sync_request().to_string())
}

// ---------------------------------------------------------------- delta packets

/// Opaque codec handle (see `DeltaCodec` in @mesh2play/sync).
pub struct M2pDeltaCodec(DeltaCodec);

/// Creates a codec from an ORDERED schema: `[["x",{"step":0.25}],["hp","int"]]`.
#[no_mangle]
pub unsafe extern "C" fn m2p_delta_codec_new(schema_json: *const c_char) -> *mut M2pDeltaCodec {
    json_arg(schema_json).and_then(|s| ok(DeltaCodec::from_json(&s))).map(|c| Box::into_raw(Box::new(M2pDeltaCodec(c)))).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub unsafe extern "C" fn m2p_delta_codec_free(c: *mut M2pDeltaCodec) {
    if !c.is_null() {
        drop(Box::from_raw(c));
    }
}

/// Encodes a packet (JSON) to bytes. Free the result with `m2p_bytes_free(ptr, len)`.
#[no_mangle]
pub unsafe extern "C" fn m2p_delta_encode(c: *const M2pDeltaCodec, packet_json: *const c_char, out_len: *mut usize) -> *mut u8 {
    if c.is_null() || out_len.is_null() {
        set_error("null argument");
        return std::ptr::null_mut();
    }
    let Some(bytes) = json_arg(packet_json).and_then(|p| ok((*c).0.encode(&p))) else { return std::ptr::null_mut() };
    let boxed = bytes.into_boxed_slice();
    *out_len = boxed.len();
    Box::into_raw(boxed) as *mut u8
}

/// Decodes bytes to a packet (JSON). NULL on malformed input (see `m2p_last_error`).
#[no_mangle]
pub unsafe extern "C" fn m2p_delta_decode(c: *const M2pDeltaCodec, bytes: *const u8, len: usize) -> *mut c_char {
    if c.is_null() || (bytes.is_null() && len > 0) {
        set_error("null argument");
        return std::ptr::null_mut();
    }
    let slice = if len == 0 { &[][..] } else { std::slice::from_raw_parts(bytes, len) };
    ok((*c).0.decode(slice)).map(|v| out(v.to_string())).unwrap_or(std::ptr::null_mut())
}

/// Frees a buffer returned by `m2p_delta_encode`.
#[no_mangle]
pub unsafe extern "C" fn m2p_bytes_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
    }
}

// ---------------------------------------------------------------- sectors

/// Sector containing (x, y) in a `width`×`height` world of `size`-tile sectors.
#[no_mangle]
pub extern "C" fn m2p_sector_of(width: f64, height: f64, size: f64, x: f64, y: f64) -> i64 {
    let Some(g) = grid(width, height, size) else { return -1 };
    g.sector_of(x, y)
}

/// Sticky owner (`current` = -1 for none): changes only once the entity is `margin` tiles inside another sector.
#[no_mangle]
pub extern "C" fn m2p_sector_owner(width: f64, height: f64, size: f64, current: i64, x: f64, y: f64, margin: f64) -> i64 {
    let Some(g) = grid(width, height, size) else { return -1 };
    g.owner_of(current, x, y, margin)
}

/// The grid, or -1 from the caller and an error (a panic across the C API would abort the game).
fn grid(width: f64, height: f64, size: f64) -> Option<SectorGrid> {
    let g = SectorGrid::try_new(width, height, size);
    if g.is_none() {
        set_error("sizes must be finite and > 0");
    }
    g
}

#[cfg(test)]
mod null_and_bounds_tests {
    use super::*;

    #[test]
    fn null_handles_and_bad_grids_are_errors_not_crashes() {
        unsafe {
            assert_eq!(m2p_rng_next(std::ptr::null_mut()), 0);
            assert_eq!(m2p_rng_int(std::ptr::null_mut(), 3, 9), 3);
            assert!(m2p_attempt_head(std::ptr::null()).is_null());
        }
        assert_eq!(m2p_sector_of(0.0, 100.0, 10.0, 5.0, 5.0), -1); // used to panic: clamp(0, -1)
        assert_eq!(m2p_sector_owner(100.0, 100.0, f64::NAN, -1, 5.0, 5.0, 2.0), -1);
        assert_eq!(m2p_sector_of(1e300, 1e300, 1e-300, 5.0, 5.0), -1); // too many sectors
        assert_eq!(m2p_sector_of(100.0, 100.0, 10.0, 15.0, 25.0), 21);
        assert_eq!(m2p_sector_of(100.0, 100.0, 10.0, f64::NAN, 0.0), 0);
    }
}
