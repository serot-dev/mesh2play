// Mesh2Play — developed by Serot.Dev — MIT License
//! Proof-of-Play receipts: ids, Merkle roots and batch signatures.

use crate::crypto::{hash_value, sign_value};
use crate::json::{canonical_json, JsonError};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

/// Receipt id = SHA-256 of its canonical JSON (`receiptId`).
pub fn receipt_id(receipt: &Value) -> Result<String, JsonError> {
    hash_value(receipt)
}

/// Merkle root identical to `MerkleTree` (0x00 leaves, 0x01 nodes, odd node promoted).
pub fn merkle_root(values: &[Value]) -> Result<String, JsonError> {
    let mut level: Vec<[u8; 32]> = values
        .iter()
        .map(|v| {
            let mut h = Sha256::new();
            h.update([0u8]);
            h.update(canonical_json(v)?.as_bytes());
            Ok(h.finalize().into())
        })
        .collect::<Result<_, JsonError>>()?;
    if level.is_empty() {
        return Ok(String::new());
    }
    while level.len() > 1 {
        level = level
            .chunks(2)
            .map(|pair| {
                if pair.len() == 2 {
                    let mut h = Sha256::new();
                    h.update([1u8]);
                    h.update(pair[0]);
                    h.update(pair[1]);
                    h.finalize().into()
                } else {
                    pair[0]
                }
            })
            .collect();
    }
    Ok(hex::encode(level[0]))
}

/// What tribunal members sign for a batch (`batchHeader`).
pub fn batch_header(receipts: &[Value]) -> Result<Value, JsonError> {
    Ok(json!({ "t": "mesh2play-batch", "root": merkle_root(receipts)?, "count": receipts.len() }))
}

/// One signature for a whole batch (`signBatch`): `{ node, sig }`.
pub fn sign_batch(secret_hex: &str, node: &str, receipts: &[Value]) -> Result<Value, JsonError> {
    Ok(json!({ "node": node, "sig": sign_value(secret_hex, &batch_header(receipts)?)? }))
}
