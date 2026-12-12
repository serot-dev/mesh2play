// Mesh2Play — developed by Serot.Dev — MIT License
//! Differential fuzzing helper: reads hex packets (one per line) on stdin and
//! prints each decoded packet as JSON, or `ERR`. Used by
//! `packages/sync/test/delta-native.test.ts` to compare with the TypeScript decoder.
use std::io::BufRead;
fn main() {
    let schema: serde_json::Value = serde_json::from_str(&std::env::args().nth(1).expect("schema")).unwrap();
    let codec = mesh2play_core::delta::DeltaCodec::from_json(&schema).unwrap();
    for line in std::io::stdin().lock().lines() {
        let bytes = hex::decode(line.unwrap().trim()).unwrap();
        match codec.decode(&bytes) {
            Ok(v) => println!("{v}"),
            Err(_) => println!("ERR"),
        }
    }
}
