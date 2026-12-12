// Mesh2Play — developed by Serot.Dev — MIT License
//! Bit-for-bit compatibility with the TypeScript reference (vectors from native/vectors.ts).

use mesh2play_core::*;
use serde_json::Value;

fn vectors() -> Value {
    serde_json::from_str(include_str!("vectors.json")).unwrap()
}

fn parts(v: &Value) -> Vec<SeedPart<'_>> {
    v.as_array().unwrap().iter().map(|x| match x {
        Value::String(s) => SeedPart::Str(s),
        n => SeedPart::Num(n.as_f64().unwrap()),
    }).collect()
}

#[test]
fn rng_matches_typescript() {
    for case in vectors()["rng"].as_array().unwrap() {
        let mut r = Rng::new(case["seed"].as_u64().unwrap() as u32);
        for x in case["next"].as_array().unwrap() { assert_eq!(r.next_u32() as u64, x.as_u64().unwrap()); }
        for x in case["ints"].as_array().unwrap() { assert_eq!(r.int(1, 6), x.as_i64().unwrap()); }
        for x in case["wide"].as_array().unwrap() { assert_eq!(r.int(-1_000_000, 3_000_000_000), x.as_i64().unwrap()); }
        for x in case["chances"].as_array().unwrap() { assert_eq!(r.chance(2500), x.as_bool().unwrap()); }
        let st: Vec<u64> = case["state"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap()).collect();
        assert_eq!(r.state().map(|x| x as u64).to_vec(), st);
    }
}

#[test]
fn seed_from_matches_typescript() {
    for case in vectors()["seeds"].as_array().unwrap() {
        assert_eq!(seed_from(&parts(&case["parts"])) as u64, case["seed"].as_u64().unwrap(), "{}", case["parts"]);
    }
}

#[test]
fn canonical_json_and_hashes_match() {
    let v = vectors();
    for case in v["json"].as_array().unwrap() {
        assert_eq!(canonical_json(&case["value"]).unwrap(), case["canonical"].as_str().unwrap());
        assert_eq!(hash_state(&case["value"]).unwrap() as u64, case["hashState"].as_u64().unwrap());
        assert_eq!(hash_value(&case["value"]).unwrap(), case["hashValue"].as_str().unwrap());
    }
    for case in v["fnv"].as_array().unwrap() {
        assert_eq!(fnv1a(case["s"].as_str().unwrap()) as u64, case["h"].as_u64().unwrap());
    }
    assert_eq!(js_number(-0.0), "0");
    assert!(canonical_json(&serde_json::json!(f64::NAN)).is_ok()); // serde maps NaN to null
}

#[test]
fn signatures_match_and_verify() {
    let v = vectors();
    let (sk, pk) = (v["keys"]["sk"].as_str().unwrap(), v["keys"]["pk"].as_str().unwrap());
    assert_eq!(public_key_of(sk).unwrap(), pk);
    for case in v["signed"].as_array().unwrap() {
        let sig = sign_value(sk, &case["value"]).unwrap();
        assert_eq!(sig, case["sig"].as_str().unwrap());
        assert!(verify_value(pk, &case["value"], &sig));
        assert!(!verify_value(pk, &serde_json::json!({"other": 1}), &sig));
    }
    let k = generate_key_pair();
    let msg = serde_json::json!({ "hello": "unity" });
    assert!(verify_value(&k.public_key, &msg, &sign_value(&k.secret_key, &msg).unwrap()));
    assert!(!verify_value("zz", &msg, "00"));
}

#[test]
fn receipts_and_batches_match() {
    let v = vectors();
    let r = &v["receipts"];
    let receipts = r["receipts"].as_array().unwrap();
    for (i, rec) in receipts.iter().enumerate() {
        assert_eq!(receipt_id(rec).unwrap(), r["ids"][i].as_str().unwrap());
    }
    for (n, root) in r["merkle"].as_array().unwrap().iter().enumerate() {
        assert_eq!(merkle_root(&receipts[..n + 1]).unwrap(), root.as_str().unwrap());
    }
    assert_eq!(batch_header(receipts).unwrap(), r["header"]);
    let sk = v["keys"]["sk"].as_str().unwrap();
    assert_eq!(sign_batch(sk, v["keys"]["pk"].as_str().unwrap(), receipts).unwrap(), r["batchSig"]);
}

#[test]
fn attempt_chain_and_sealed_loot_match() {
    let v = vectors();
    let a = &v["attempt"];
    let mut c = AttemptChain::new(a["checkpoint"].as_str().unwrap());
    let heads = a["heads"].as_array().unwrap();
    assert_eq!(c.append(1, serde_json::json!({"move": "n"}), None).unwrap(), heads[0].as_str().unwrap());
    assert_eq!(c.append(5, serde_json::json!({"attack": 7}), Some("state-hash")).unwrap(), heads[1].as_str().unwrap());
    assert_eq!(c.append(5, serde_json::json!([1, 2.5, "x"]), None).unwrap(), heads[2].as_str().unwrap());
    assert!(c.append(4, Value::Null, None).is_err());
    assert_eq!(c.to_json(), a["log"]);
    assert!(AttemptChain::verify(&a["log"], heads[2].as_str().unwrap()));
    let mut bad = a["log"].clone();
    bad["entries"][0]["action"]["move"] = "s".into();
    assert!(!AttemptChain::verify(&bad, heads[2].as_str().unwrap()));

    let s = &v["sealed"];
    let mut r = sealed_rng(s["seed"].as_str().unwrap(), &parts(&s["labels"])).unwrap();
    for x in s["ints"].as_array().unwrap() { assert_eq!(r.int(1, 1000), x.as_i64().unwrap()); }
    assert!(sealed_rng("nope", &[]).is_err());
}

#[test]
fn delta_packets_match_typescript_byte_for_byte() {
    let v = vectors();
    let codec = DeltaCodec::from_json(&v["delta"]["schema"]).unwrap();
    for case in v["delta"]["packets"].as_array().unwrap() {
        let bytes = codec.encode(&case["packet"]).unwrap();
        assert_eq!(hex::encode(&bytes), case["hex"].as_str().unwrap(), "{}", case["packet"]);
        assert_eq!(codec.decode(&bytes).unwrap(), case["decoded"], "{}", case["packet"]);
    }
    assert!(codec.decode(&[1, 0xff, 0xff, 0x03]).unwrap_err().contains("too many"));
    assert!(codec.decode(&[1, 0, 0, 0, 9]).is_err()); // trailing bytes
}

#[test]
fn sector_ownership_matches_typescript() {
    let v = &vectors()["sectors"];
    let g = SectorGrid::new(v["width"].as_f64().unwrap(), v["height"].as_f64().unwrap(), v["size"].as_f64().unwrap());
    let mut owner = -1;
    for p in v["points"].as_array().unwrap() {
        let (x, y) = (p["x"].as_f64().unwrap(), p["y"].as_f64().unwrap());
        assert_eq!(g.sector_of(x, y), p["sector"].as_i64().unwrap());
        owner = g.owner_of(owner, x, y, v["margin"].as_f64().unwrap());
        assert_eq!(owner, p["owner"].as_i64().unwrap());
    }
}


#[test]
fn delta_decoder_refuses_hostile_packets() {
    use mesh2play_core::delta::DeltaCodec;
    let codec = DeltaCodec::from_json(&serde_json::json!([["hp", "int"], ["f", "f32"]])).unwrap();
    let bad: &[&str] = &[
        "00010001010000",                           // key 1: no field index 0
        "0001000104000000c07f0000",                 // f32 NaN
        "00010001000171040000000000f07f0000",       // tagged f64 +Infinity
        "0001000100095f5f70726f746f5f5f03020000",   // field named __proto__
        "0001feffffffffffff7f000000",               // entity id beyond 2^53
        "ffffffffffffff7f000000",                   // tick beyond 2^53
        "0001000100ffffffffffffff7f0000",           // string longer than the packet
    ];
    for h in bad {
        assert!(codec.decode(&hex::decode(h).unwrap()).is_err(), "{h} was accepted");
    }
    assert!(codec.encode(&serde_json::json!({"tick": 0, "spawn": [[1, {"__proto__": 1}]]})).is_err());
    assert!(codec.encode(&serde_json::json!({"tick": 0, "spawn": [[1, {"f": 1e300}]]})).is_err());
}
