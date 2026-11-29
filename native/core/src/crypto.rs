// Mesh2Play — developed by Serot.Dev — MIT License
//! SHA-256 and Ed25519 over canonical JSON, compatible with `@mesh2play/trust`,
//! the PHP hub (libsodium) and Node (OpenSSL). Verification is strict (RFC 8032).

use crate::json::{canonical_json, JsonError};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde_json::Value;
use sha2::{Digest, Sha256};

/// Ed25519 key pair in hex (32-byte seed + 32-byte public key).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeyPair {
    pub public_key: String,
    pub secret_key: String,
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

/// SHA-256 of the canonical JSON (`hashValue`).
pub fn hash_value(v: &Value) -> Result<String, JsonError> {
    Ok(sha256_hex(canonical_json(v)?.as_bytes()))
}

fn signing_key(secret_hex: &str) -> Result<SigningKey, JsonError> {
    let bytes: [u8; 32] = hex::decode(secret_hex)
        .ok()
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| JsonError("secret key must be 64 hex chars".into()))?;
    Ok(SigningKey::from_bytes(&bytes))
}

/// New key pair from the operating system's secure randomness.
pub fn generate_key_pair() -> KeyPair {
    let mut seed = [0u8; 32];
    getrandom::getrandom(&mut seed).expect("OS randomness unavailable");
    let sk = SigningKey::from_bytes(&seed);
    KeyPair { public_key: hex::encode(sk.verifying_key().to_bytes()), secret_key: hex::encode(seed) }
}

pub fn public_key_of(secret_hex: &str) -> Result<String, JsonError> {
    Ok(hex::encode(signing_key(secret_hex)?.verifying_key().to_bytes()))
}

/// Signs the canonical JSON of a value (`signValue`).
pub fn sign_value(secret_hex: &str, v: &Value) -> Result<String, JsonError> {
    let msg = canonical_json(v)?;
    Ok(hex::encode(signing_key(secret_hex)?.sign(msg.as_bytes()).to_bytes()))
}

/// Strict verification (`verifyValue`). Never panics: bad input → `false`.
pub fn verify_value(public_hex: &str, v: &Value, sig_hex: &str) -> bool {
    let (Ok(pk), Ok(sig), Ok(msg)) = (hex::decode(public_hex), hex::decode(sig_hex), canonical_json(v)) else {
        return false;
    };
    let (Ok(pk), Ok(sig)) = (<[u8; 32]>::try_from(pk.as_slice()), <[u8; 64]>::try_from(sig.as_slice())) else {
        return false;
    };
    let Ok(vk) = VerifyingKey::from_bytes(&pk) else { return false };
    vk.verify_strict(msg.as_bytes(), &Signature::from_bytes(&sig)).is_ok()
}
