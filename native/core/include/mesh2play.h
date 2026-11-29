// Mesh2Play — developed by Serot.Dev — MIT License
/*
 * mesh2play.h — C ABI of the Mesh2Play native core (Rust).
 * Bit-compatible with the TypeScript packages: same random sequences, same
 * hashes, same Ed25519 signatures, same receipts and Merkle roots.
 *
 * Conventions
 *   - Strings are UTF-8 and NUL-terminated; JSON is passed as text.
 *   - Every returned `char*` must be released with m2p_string_free().
 *   - On error: NULL (or 0) is returned and m2p_last_error() explains why.
 *   - Handles are released with their *_free function.
 */
#ifndef MESH2PLAY_H
#define MESH2PLAY_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct M2pRng M2pRng;
typedef struct M2pAttemptChain M2pAttemptChain;

/* Library */
const char *m2p_version(void);
const char *m2p_last_error(void);
void m2p_string_free(char *s);

/* Deterministic RNG (SFC32), identical to Rng/seedFrom in @mesh2play/core */
M2pRng *m2p_rng_new(uint32_t seed);
uint32_t m2p_seed_from(const char *parts_json);              /* e.g. "[\"boss\", 7]" */
M2pRng *m2p_sealed_rng(const char *seed_hex, const char *labels_json); /* labels may be NULL */
void m2p_rng_free(M2pRng *rng);
uint32_t m2p_rng_next(M2pRng *rng);
int64_t m2p_rng_int(M2pRng *rng, int64_t min, int64_t max); /* inclusive */
int32_t m2p_rng_chance(M2pRng *rng, uint32_t basis_points);
void m2p_rng_get_state(const M2pRng *rng, uint32_t out_state[4]);
void m2p_rng_set_state(M2pRng *rng, const uint32_t state[4]);

/* Canonical JSON and hashing */
char *m2p_canonical_json(const char *json);
char *m2p_hash_value(const char *json);      /* SHA-256 hex */
uint32_t m2p_hash_state(const char *json);   /* FNV-1a fingerprint */

/* Ed25519 over canonical JSON (strict RFC 8032 verification) */
char *m2p_generate_key_pair(void);           /* {"publicKey":…,"secretKey":…} */
char *m2p_public_key_of(const char *secret_hex);
char *m2p_sign_value(const char *secret_hex, const char *json);
int32_t m2p_verify_value(const char *public_hex, const char *json, const char *sig_hex);

/* Proof-of-Play receipts */
char *m2p_receipt_id(const char *receipt_json);
char *m2p_merkle_root(const char *values_json);
char *m2p_batch_header(const char *receipts_json);
char *m2p_sign_batch(const char *secret_hex, const char *node_hex, const char *receipts_json);

/* Attempt chain (solo/offline anti-replay) */
M2pAttemptChain *m2p_attempt_new(const char *checkpoint);
M2pAttemptChain *m2p_attempt_from_json(const char *log_json);
void m2p_attempt_free(M2pAttemptChain *chain);
char *m2p_attempt_append(M2pAttemptChain *chain, int64_t tick, const char *action_json, const char *state_hash);
char *m2p_attempt_head(const M2pAttemptChain *chain);
char *m2p_attempt_to_json(const M2pAttemptChain *chain);
char *m2p_attempt_sync_request(const M2pAttemptChain *chain);

/* Binary delta packets (same bytes as DeltaCodec in @mesh2play/sync) */
typedef struct M2pDeltaCodec M2pDeltaCodec;
M2pDeltaCodec *m2p_delta_codec_new(const char *schema_json);  /* ordered: [["x",{"step":0.25}],["hp","int"]] */
void m2p_delta_codec_free(M2pDeltaCodec *codec);
uint8_t *m2p_delta_encode(const M2pDeltaCodec *codec, const char *packet_json, size_t *out_len); /* free with m2p_bytes_free */
char *m2p_delta_decode(const M2pDeltaCodec *codec, const uint8_t *bytes, size_t len);          /* packet JSON */
void m2p_bytes_free(uint8_t *bytes, size_t len);

/* Sectors (same as SectorGrid in @mesh2play/world) */
int64_t m2p_sector_of(double width, double height, double size, double x, double y);
int64_t m2p_sector_owner(double width, double height, double size, int64_t current, double x, double y, double margin); /* current = -1: none */

#ifdef __cplusplus
}
#endif
#endif /* MESH2PLAY_H */
