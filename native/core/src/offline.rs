// Mesh2Play — developed by Serot.Dev — MIT License
//! Sealed loot and attempt chains (solo/offline anti-replay), as in `@mesh2play/trust`.

use crate::crypto::hash_value;
use crate::json::JsonError;
use crate::rng::{seed_from, Rng, SeedPart};
use serde_json::{json, Map, Value};

/// Generator for a hub-sealed seed (`sealedRng`): same drop on every retry.
pub fn sealed_rng(seed_hex: &str, labels: &[SeedPart]) -> Result<Rng, JsonError> {
    if seed_hex.len() != 64 || !seed_hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err(JsonError("sealed_rng: seed must be 64 lowercase hex chars".into()));
    }
    let mut parts = vec![SeedPart::Str("sealed"), SeedPart::Str(seed_hex)];
    parts.extend_from_slice(labels);
    Ok(Rng::new(seed_from(&parts)))
}

/// Hash-chained log of offline actions (`AttemptChain`).
#[derive(Clone, Debug)]
pub struct AttemptChain {
    checkpoint: String,
    entries: Vec<Value>,
    head: String,
    last_tick: Option<i64>,
}

impl AttemptChain {
    pub fn new(checkpoint: &str) -> Self {
        AttemptChain { checkpoint: checkpoint.into(), entries: vec![], head: checkpoint.into(), last_tick: None }
    }

    /// Appends an action; returns the new head hash.
    pub fn append(&mut self, tick: i64, action: Value, state: Option<&str>) -> Result<String, JsonError> {
        if matches!(self.last_tick, Some(t) if tick < t) {
            return Err(JsonError("AttemptChain: ticks must not go back".into()));
        }
        let mut e = Map::new();
        e.insert("i".into(), json!(self.entries.len()));
        e.insert("prev".into(), json!(self.head));
        e.insert("tick".into(), json!(tick));
        e.insert("action".into(), action);
        if let Some(s) = state.filter(|s| !s.is_empty()) {
            e.insert("state".into(), json!(s));
        }
        let e = Value::Object(e);
        self.head = hash_value(&e)?;
        self.entries.push(e);
        self.last_tick = Some(tick);
        Ok(self.head.clone())
    }

    pub fn head(&self) -> &str {
        &self.head
    }
    pub fn len(&self) -> usize {
        self.entries.len()
    }
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// `{ checkpoint, entries }`, interchangeable with the TypeScript `toJSON()`.
    pub fn to_json(&self) -> Value {
        json!({ "checkpoint": self.checkpoint, "entries": self.entries })
    }

    /// Body for `POST /v1/offline/sync`.
    pub fn sync_request(&self) -> Value {
        json!({ "checkpoint": self.checkpoint, "head": self.head, "length": self.entries.len() })
    }

    /// Restores a log and checks every link.
    pub fn from_json(v: &Value) -> Result<Self, JsonError> {
        let cp = v["checkpoint"].as_str().ok_or_else(|| JsonError("missing checkpoint".into()))?;
        let mut c = AttemptChain::new(cp);
        for e in v["entries"].as_array().ok_or_else(|| JsonError("missing entries".into()))? {
            if e["i"].as_u64() != Some(c.entries.len() as u64) || e["prev"].as_str() != Some(c.head.as_str()) {
                return Err(JsonError(format!("AttemptChain: broken link at {}", c.entries.len())));
            }
            let tick = e["tick"].as_i64().ok_or_else(|| JsonError("bad tick".into()))?;
            c.append(tick, e["action"].clone(), e["state"].as_str())?;
        }
        Ok(c)
    }

    pub fn verify(log: &Value, head: &str) -> bool {
        AttemptChain::from_json(log).map(|c| c.head == head).unwrap_or(false)
    }
}
