// Mesh2Play — developed by Serot.Dev — MIT License
//! Canonical JSON identical to `canonicalJson` in `@mesh2play/core`
//! (sorted keys by UTF-16 code units, JavaScript number formatting).

use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsonError(pub String);

impl std::fmt::Display for JsonError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for JsonError {}

/// Formats a number exactly like JavaScript's `String(n)`.
pub fn js_number(n: f64) -> String {
    if n == 0.0 {
        return "0".into(); // also -0
    }
    let mut b = ryu_js::Buffer::new();
    b.format(n).to_string()
}

fn number(n: &serde_json::Number) -> Result<String, JsonError> {
    // Integers that JavaScript represents exactly print as plain integers;
    // anything else goes through f64, exactly as JSON.parse would have done.
    if let Some(i) = n.as_i64() {
        if i.unsigned_abs() <= 1u64 << 53 {
            return Ok(i.to_string());
        }
    }
    if let Some(u) = n.as_u64() {
        if u <= 1u64 << 53 {
            return Ok(u.to_string());
        }
    }
    let f = n.as_f64().ok_or_else(|| JsonError("unsupported number".into()))?;
    if !f.is_finite() {
        return Err(JsonError("non-finite number".into()));
    }
    Ok(js_number(f))
}

/// `JSON.stringify` of a string.
pub fn js_string(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

fn write(v: &Value, out: &mut String) -> Result<(), JsonError> {
    match v {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => out.push_str(&number(n)?),
        Value::String(s) => js_string(s, out),
        Value::Array(a) => {
            out.push('[');
            for (i, x) in a.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write(x, out)?;
            }
            out.push(']');
        }
        Value::Object(m) => {
            let mut keys: Vec<&String> = m.keys().collect();
            keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
            out.push('{');
            for (i, k) in keys.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                js_string(k, out);
                out.push(':');
                write(&m[*k], out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

/// Canonical JSON of a value.
pub fn canonical_json(v: &Value) -> Result<String, JsonError> {
    let mut out = String::new();
    write(v, &mut out)?;
    Ok(out)
}

/// 32-bit FNV-1a over UTF-16 code units (same as `fnv1a`). Not cryptographic.
pub fn fnv1a(s: &str) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for unit in s.encode_utf16() {
        h ^= unit as u32;
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}

/// Fast state fingerprint (same as `hashState`).
pub fn hash_state(v: &Value) -> Result<u32, JsonError> {
    Ok(fnv1a(&canonical_json(v)?))
}
