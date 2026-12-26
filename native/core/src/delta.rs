// Mesh2Play — developed by Serot.Dev — MIT License
//! Binary delta packets, byte-for-byte the same as `DeltaCodec` in
//! `@mesh2play/verified`. Packets are passed as JSON values
//! (`{"tick":…,"spawn":[[id,{…}]],"update":[[id,{…}]],"despawn":[…]}`).

use serde_json::{Map, Number, Value};

/// How one field travels (see the TypeScript docs).
#[derive(Clone, Debug, PartialEq)]
pub enum FieldCodec {
    Int,
    F32,
    F64,
    Bool,
    Str,
    Step(f64),
}

const MAX_INT: f64 = 4_503_599_627_370_496.0; // 2^52
const TAG_NULL: u8 = 0;
const TAG_FALSE: u8 = 1;
const TAG_TRUE: u8 = 2;
const TAG_INT: u8 = 3;
const TAG_F64: u8 = 4;
const TAG_STR: u8 = 5;

/// A codec with a fixed schema (field order matters: both sides must agree).
pub struct DeltaCodec {
    names: Vec<String>,
    codecs: Vec<FieldCodec>,
    pub max_entities: u64,
    pub max_fields: u64,
}

fn err<T>(m: &str) -> Result<T, String> {
    Err(format!("delta: {m}"))
}

impl DeltaCodec {
    /// `schema`: ordered `(name, codec)` pairs.
    pub fn new(schema: Vec<(String, FieldCodec)>) -> Result<Self, String> {
        for (_, c) in &schema {
            if let FieldCodec::Step(s) = c {
                if s.is_nan() || *s <= 0.0 {
                    return err("step must be > 0");
                }
            }
        }
        let (names, codecs) = schema.into_iter().unzip();
        Ok(Self { names, codecs, max_entities: 4096, max_fields: 64 })
    }

    /// Parses `[["x",{"step":0.25}],["hp","int"],…]`.
    pub fn from_json(schema: &Value) -> Result<Self, String> {
        let arr = schema.as_array().ok_or("delta: schema must be an array of [name, codec]")?;
        let mut out = Vec::new();
        for pair in arr {
            let (name, c) = match pair.as_array().map(|p| p.as_slice()) {
                Some([Value::String(n), c]) => (n.clone(), c),
                _ => return err("schema entries are [name, codec]"),
            };
            let codec = match c {
                Value::String(s) => match s.as_str() {
                    "int" => FieldCodec::Int,
                    "f32" => FieldCodec::F32,
                    "f64" => FieldCodec::F64,
                    "bool" => FieldCodec::Bool,
                    "str" => FieldCodec::Str,
                    _ => return err("unknown codec"),
                },
                Value::Object(o) => FieldCodec::Step(o.get("step").and_then(Value::as_f64).ok_or("delta: step must be a number")?),
                _ => return err("unknown codec"),
            };
            out.push((name, codec));
        }
        Self::new(out)
    }

    pub fn encode(&self, p: &Value) -> Result<Vec<u8>, String> {
        let mut w = Vec::with_capacity(256);
        uint(&mut w, num(p.get("tick").unwrap_or(&Value::Null)).filter(|t| *t >= 0.0 && t.fract() == 0.0 && *t <= MAX_SAFE).ok_or("delta: bad tick")?);
        for key in ["spawn", "update"] {
            self.entities(&mut w, p.get(key))?;
        }
        let mut gone: Vec<f64> = match p.get("despawn") {
            Some(Value::Array(a)) => a.iter().map(|v| num(v).filter(|x| safe(*x)).ok_or("delta: entity ids must be safe integers")).collect::<Result<_, _>>()?,
            _ => vec![],
        };
        gone.sort_by(|a, b| a.partial_cmp(b).unwrap());
        uint(&mut w, gone.len() as f64);
        let mut prev = 0.0;
        for id in gone {
            if id - prev < -MAX_INT {
                return err("entity ids below -2^52 are not supported");
            }
            int(&mut w, id - prev);
            prev = id;
        }
        Ok(w)
    }

    fn entities(&self, w: &mut Vec<u8>, list: Option<&Value>) -> Result<(), String> {
        let mut items: Vec<(f64, &Map<String, Value>)> = Vec::new();
        if let Some(Value::Array(a)) = list {
            for e in a {
                match e.as_array().map(|x| x.as_slice()) {
                    Some([id, Value::Object(state)]) => {
                        let id = num(id).filter(|v| safe(*v)).ok_or("delta: entity ids must be safe integers")?;
                        items.push((id, state));
                    }
                    _ => return err("entries are [id, state]"),
                }
            }
        }
        items.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        uint(w, items.len() as f64);
        let mut prev = 0.0;
        for (id, state) in items {
            if id - prev < -MAX_INT {
                return err("entity ids below -2^52 are not supported");
            }
            int(w, id - prev);
            prev = id;
            uint(w, state.len() as f64);
            // serde_json keeps keys sorted: the same order the TypeScript encoder uses.
            for (k, v) in state {
                self.field(w, k, v)?;
            }
        }
        Ok(())
    }

    fn field(&self, w: &mut Vec<u8>, k: &str, v: &Value) -> Result<(), String> {
        let Some(i) = self.names.iter().position(|n| n == k) else {
            if k == "__proto__" {
                return err("reserved field name");
            }
            uint(w, 0.0);
            str_(w, k);
            return tagged(w, v);
        };
        uint(w, ((i + 1) * 2 + usize::from(v.is_null())) as f64);
        if v.is_null() {
            return Ok(());
        }
        match &self.codecs[i] {
            FieldCodec::Int => {
                let n = num(v).filter(|n| n.fract() == 0.0 && n.abs() <= MAX_INT).ok_or_else(|| format!("delta: {k} must be an integer"))?;
                int(w, n);
            }
            FieldCodec::F32 => {
                let x = num(v).ok_or_else(|| format!("delta: {k} must be a finite number"))?;
                if x.abs() > f32::MAX as f64 {
                    return Err(format!("delta: {k} out of range for f32"));
                }
                w.extend_from_slice(&(x as f32).to_le_bytes());
            }
            FieldCodec::F64 => w.extend_from_slice(&num(v).ok_or_else(|| format!("delta: {k} must be a finite number"))?.to_le_bytes()),
            FieldCodec::Bool => w.push(u8::from(truthy(v))),
            FieldCodec::Str => str_(w, &match v {
                Value::String(s) => s.clone(),
                other => js_string(other),
            }),
            FieldCodec::Step(step) => {
                let q = js_round(num(v).ok_or_else(|| format!("delta: {k} must be a number"))? / step);
                if q.abs() > MAX_INT {
                    return Err(format!("delta: {k} out of range for its step"));
                }
                int(w, q);
            }
        }
        Ok(())
    }

    pub fn decode(&self, b: &[u8]) -> Result<Value, String> {
        let mut r = Reader { b, i: 0 };
        let mut p = Map::new();
        let tick = r.uint()?;
        if tick > MAX_SAFE {
            return err("number too large");
        }
        p.insert("tick".into(), js_num(tick));
        let spawn = self.read_entities(&mut r)?;
        let update = self.read_entities(&mut r)?;
        let n = r.count(self.max_entities)?;
        let mut despawn = Vec::new();
        let mut prev = 0.0;
        for _ in 0..n {
            prev += r.int()?;
            despawn.push(js_num(safe_id(prev)?));
        }
        if r.i != b.len() {
            return err("trailing bytes");
        }
        if !spawn.is_empty() {
            p.insert("spawn".into(), Value::Array(spawn));
        }
        if !update.is_empty() {
            p.insert("update".into(), Value::Array(update));
        }
        if !despawn.is_empty() {
            p.insert("despawn".into(), Value::Array(despawn));
        }
        Ok(Value::Object(p))
    }

    fn read_entities(&self, r: &mut Reader) -> Result<Vec<Value>, String> {
        let n = r.count(self.max_entities)?;
        let mut out = Vec::new();
        let mut prev = 0.0;
        for _ in 0..n {
            prev += r.int()?;
            safe_id(prev)?;
            let fields = r.count(self.max_fields)?;
            let mut state = Map::new();
            for _ in 0..fields {
                let (k, v) = self.read_field(r)?;
                state.insert(k, v);
            }
            out.push(Value::Array(vec![js_num(prev), Value::Object(state)]));
        }
        Ok(out)
    }

    fn read_field(&self, r: &mut Reader) -> Result<(String, Value), String> {
        let key = r.uint()?;
        if key == 0.0 {
            let k = r.str()?;
            if k == "__proto__" {
                return err("reserved field name");
            }
            return Ok((k, read_tagged(r)?));
        }
        let i = ((key / 2.0).floor() as usize).checked_sub(1).filter(|i| *i < self.names.len()).ok_or("delta: unknown field")?;
        let k = self.names[i].clone();
        if key % 2.0 == 1.0 {
            return Ok((k, Value::Null));
        }
        let v = match &self.codecs[i] {
            FieldCodec::Int => js_num(r.int()?),
            FieldCodec::F32 => js_num(finite(f32::from_le_bytes(r.take(4)?.try_into().unwrap()) as f64)?),
            FieldCodec::F64 => js_num(finite(f64::from_le_bytes(r.take(8)?.try_into().unwrap()))?),
            FieldCodec::Bool => Value::Bool(r.byte()? != 0),
            FieldCodec::Str => Value::String(r.str()?),
            // Same as `+(q * step).toPrecision(15)` in TypeScript.
            FieldCodec::Step(step) => js_num(finite(format!("{:.14e}", finite(r.int()? * step)?).parse::<f64>().unwrap())?),
        };
        Ok((k, v))
    }
}

fn num(v: &Value) -> Option<f64> {
    v.as_f64()
}

const MAX_SAFE: f64 = 9_007_199_254_740_991.0;

fn safe(x: f64) -> bool {
    x.fract() == 0.0 && x.abs() <= MAX_SAFE
}

fn safe_id(x: f64) -> Result<f64, String> {
    if safe(x) { Ok(x) } else { err("entity ids must be safe integers") }
}

/// NaN and ±Infinity are refused, like the TypeScript decoder.
fn finite(x: f64) -> Result<f64, String> {
    if x.is_finite() { Ok(x) } else { err("non-finite number") }
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(s) => !s.is_empty(),
        Value::Null => false,
        _ => true,
    }
}

fn js_string(v: &Value) -> String {
    match v {
        Value::Number(n) => crate::js_number(n.as_f64().unwrap_or(f64::NAN)),
        Value::Bool(b) => b.to_string(),
        _ => v.to_string(),
    }
}

/// `Math.round`: halves go up (towards +∞).
fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// A JSON number that prints like JavaScript (integers without `.0`).
fn js_num(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() <= 9_007_199_254_740_991.0 {
        if x < 0.0 { Value::Number((x as i64).into()) } else { Value::Number((x as u64).into()) }
    } else {
        Number::from_f64(x).map(Value::Number).unwrap_or(Value::Null)
    }
}

fn uint(w: &mut Vec<u8>, mut v: f64) {
    while v >= 128.0 {
        w.push((v % 128.0) as u8 | 0x80);
        v = (v / 128.0).floor();
    }
    w.push(v as u8);
}

fn int(w: &mut Vec<u8>, v: f64) {
    uint(w, if v >= 0.0 { v * 2.0 } else { -v * 2.0 - 1.0 });
}

fn str_(w: &mut Vec<u8>, s: &str) {
    uint(w, s.len() as f64);
    w.extend_from_slice(s.as_bytes());
}

fn tagged(w: &mut Vec<u8>, v: &Value) -> Result<(), String> {
    match v {
        Value::Null => w.push(TAG_NULL),
        Value::Bool(false) => w.push(TAG_FALSE),
        Value::Bool(true) => w.push(TAG_TRUE),
        Value::String(s) => {
            w.push(TAG_STR);
            str_(w, s);
        }
        Value::Number(n) => {
            let x = n.as_f64().unwrap_or(f64::NAN);
            if x.fract() == 0.0 && x.abs() <= MAX_INT {
                w.push(TAG_INT);
                int(w, x);
            } else {
                w.push(TAG_F64);
                w.extend_from_slice(&x.to_le_bytes());
            }
        }
        _ => return err("values must be numbers, strings, booleans or null"),
    }
    Ok(())
}

fn read_tagged(r: &mut Reader) -> Result<Value, String> {
    Ok(match r.byte()? {
        TAG_NULL => Value::Null,
        TAG_FALSE => Value::Bool(false),
        TAG_TRUE => Value::Bool(true),
        TAG_INT => js_num(r.int()?),
        TAG_F64 => js_num(finite(f64::from_le_bytes(r.take(8)?.try_into().unwrap()))?),
        TAG_STR => Value::String(r.str()?),
        _ => return err("bad type tag"),
    })
}

struct Reader<'a> {
    b: &'a [u8],
    i: usize,
}

impl Reader<'_> {
    fn take(&mut self, k: usize) -> Result<&[u8], String> {
        if self.i.checked_add(k).map_or(true, |end| end > self.b.len()) {
            return err("truncated packet");
        }
        self.i += k;
        Ok(&self.b[self.i - k..self.i])
    }
    fn byte(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }
    fn uint(&mut self) -> Result<f64, String> {
        let (mut v, mut mul) = (0.0, 1.0);
        for _ in 0..8 {
            let c = self.byte()?;
            v += (c & 0x7f) as f64 * mul;
            if c < 0x80 {
                return Ok(v);
            }
            mul *= 128.0;
        }
        err("varint too long")
    }
    fn int(&mut self) -> Result<f64, String> {
        let z = self.uint()?;
        let v = if z % 2.0 == 1.0 { -(z + 1.0) / 2.0 } else { z / 2.0 };
        if v.abs() > MAX_SAFE {
            return err("number too large");
        }
        Ok(v)
    }
    fn count(&mut self, max: u64) -> Result<u64, String> {
        let n = self.uint()?;
        if n > max as f64 {
            return err("too many entries");
        }
        Ok(n as u64)
    }
    fn str(&mut self) -> Result<String, String> {
        let len = self.uint()? as usize;
        String::from_utf8(self.take(len)?.to_vec()).map_err(|_| "delta: invalid UTF-8".to_string())
    }
}
