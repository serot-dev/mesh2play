// Mesh2Play — developed by Serot.Dev — MIT License
//! # mesh2play-core
//!
//! Native core of Mesh2Play, bit-compatible
//! with the TypeScript packages, so games built with Unity, Unreal, Godot or any
//! native engine can take part in the same Proof-of-Play network as web clients:
//!
//! - [`Rng`] / [`seed_from`]: the same deterministic random sequences.
//! - [`canonical_json`], [`hash_value`], [`hash_state`]: the same fingerprints.
//! - [`sign_value`] / [`verify_value`]: Ed25519 over canonical JSON (strict).
//! - [`receipt_id`], [`merkle_root`], [`batch_header`], [`sign_batch`]: receipts.
//! - [`sealed_rng`], [`AttemptChain`]: sealed loot and offline anti-replay.
//! - [`DeltaCodec`]: the same binary replication packets as `@mesh2play/sync`.
//! - [`SectorGrid`]: sectors and sticky ownership, as in `@mesh2play/world`.
//!
//! The [`ffi`] module exposes everything through a C ABI (`include/mesh2play.h`).

pub mod crypto;
pub mod delta;
pub mod ffi;
pub mod json;
pub mod offline;
pub mod receipt;
pub mod rng;
pub mod sectors;

pub use crypto::{generate_key_pair, hash_value, public_key_of, sha256_hex, sign_value, verify_value, KeyPair};
pub use json::{canonical_json, fnv1a, hash_state, js_number, JsonError};
pub use offline::{sealed_rng, AttemptChain};
pub use receipt::{batch_header, merkle_root, receipt_id, sign_batch};
pub use rng::{seed_from, Rng, SeedPart};
pub use delta::{DeltaCodec, FieldCodec};
pub use sectors::SectorGrid;

/// Crate version (matches the npm packages).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
