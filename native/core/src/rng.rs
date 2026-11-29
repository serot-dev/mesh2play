// Mesh2Play — developed by Serot.Dev — MIT License
//! SFC32 generator and `seed_from`, identical to `Rng`/`seedFrom` in `@mesh2play/core`.

use crate::json::js_number;

/// Deterministic pseudo-random generator (SFC32). Same seed → same sequence
/// in TypeScript, Rust, C#, C++ — this is what makes replays verifiable.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rng {
    a: u32,
    b: u32,
    c: u32,
    d: u32,
}

impl Rng {
    pub fn new(seed: u32) -> Self {
        let mut r = Rng { a: 0x9e37_79b9, b: 0x243f_6a88, c: 0xb7e1_5162, d: seed };
        for _ in 0..12 {
            r.next_u32();
        }
        r
    }

    /// Unsigned 32-bit integer.
    pub fn next_u32(&mut self) -> u32 {
        let t = self.a.wrapping_add(self.b).wrapping_add(self.d);
        self.d = self.d.wrapping_add(1);
        self.a = self.b ^ (self.b >> 9);
        self.b = self.c.wrapping_add(self.c << 3);
        self.c = self.c.rotate_left(21);
        self.c = self.c.wrapping_add(t);
        t
    }

    /// Unbiased integer in `[min, max]` (both inclusive). The range may span at most 2^32 values.
    pub fn int(&mut self, min: i64, max: i64) -> i64 {
        let (min, max) = if max < min { (max, min) } else { (min, max) };
        let span = max as i128 - min as i128 + 1; // i128: no overflow for extreme bounds
        assert!(span <= 1i128 << 32, "Rng::int: range larger than 2^32");
        let range = span as u64;
        if range <= 1 {
            return min;
        }
        assert!(range <= 1u64 << 32, "Rng::int: range larger than 2^32");
        let limit = (1u64 << 32) - ((1u64 << 32) % range);
        loop {
            let v = self.next_u32() as u64;
            if v < limit {
                return min + (v % range) as i64;
            }
        }
    }

    /// `true` with probability `bp / 10000` (basis points).
    pub fn chance(&mut self, bp: u32) -> bool {
        (self.int(0, 9999) as u32) < bp
    }

    /// Index of a random element of a list of `len` elements.
    pub fn pick_index(&mut self, len: usize) -> usize {
        assert!(len > 0, "Rng::pick_index: empty list");
        self.int(0, len as i64 - 1) as usize
    }

    /// Fisher–Yates shuffle in place (same order as `Rng.shuffle`).
    pub fn shuffle<T>(&mut self, list: &mut [T]) {
        for i in (1..list.len()).rev() {
            let j = self.int(0, i as i64) as usize;
            list.swap(i, j);
        }
    }

    pub fn state(&self) -> [u32; 4] {
        [self.a, self.b, self.c, self.d]
    }

    pub fn from_state(s: [u32; 4]) -> Self {
        Rng { a: s[0], b: s[1], c: s[2], d: s[3] }
    }
}

/// A part of a seed: strings and numbers mix differently (`"1"` ≠ `1`).
#[derive(Clone, Debug)]
pub enum SeedPart<'a> {
    Str(&'a str),
    Num(f64),
}

/// Mixes values into a 32-bit seed, identical to `seedFrom` in TypeScript.
pub fn seed_from(parts: &[SeedPart]) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for p in parts {
        let s = match p {
            SeedPart::Str(s) => format!("s{s}"),
            SeedPart::Num(n) => format!("n{}", js_number(*n)),
        };
        for unit in s.encode_utf16() {
            h ^= unit as u32;
            h = h.wrapping_mul(0x0100_0193);
        }
        h ^= 0xff;
        h = h.wrapping_mul(0x0100_0193);
    }
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h
}

#[cfg(test)]
mod review_tests {
    use super::Rng;
    #[test]
    #[should_panic(expected = "range larger than 2^32")]
    fn extreme_bounds_panic_cleanly_instead_of_overflowing() {
        Rng::new(1).int(i64::MIN, i64::MAX);
    }
}
