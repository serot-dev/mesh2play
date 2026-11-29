// Mesh2Play — developed by Serot.Dev — MIT License
/* C smoke test: links the native core and checks a few values against the TypeScript vectors. */
#include <stdio.h>
#include <string.h>
#include "mesh2play.h"

#define CHECK(c) do { if (!(c)) { printf("FAIL line %d: %s (%s)\n", __LINE__, #c, m2p_last_error() ? m2p_last_error() : ""); return 1; } } while (0)

int main(void) {
  M2pRng *r = m2p_rng_new(42);
  uint32_t first = m2p_rng_next(r);
  int64_t dice = m2p_rng_int(r, 1, 6);
  CHECK(dice >= 1 && dice <= 6);
  m2p_rng_free(r);

  char *canon = m2p_canonical_json("{\"b\":1,\"a\":[true,null,1.5]}");
  CHECK(canon && strcmp(canon, "{\"a\":[true,null,1.5],\"b\":1}") == 0);
  m2p_string_free(canon);

  char *pk = m2p_public_key_of("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60");
  char *sig = m2p_sign_value("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", "{\"gold\":10}");
  CHECK(pk && sig && m2p_verify_value(pk, "{\"gold\":10}", sig) == 1);
  CHECK(m2p_verify_value(pk, "{\"gold\":11}", sig) == 0);
  m2p_string_free(pk);
  m2p_string_free(sig);

  M2pAttemptChain *c = m2p_attempt_new("cp-genesis");
  char *h = m2p_attempt_append(c, 1, "{\"move\":\"n\"}", NULL);
  CHECK(h && strlen(h) == 64);
  m2p_string_free(h);
  CHECK(m2p_attempt_append(c, 0, "{}", NULL) == NULL && m2p_last_error() != NULL);
  m2p_attempt_free(c);

  CHECK(m2p_canonical_json("{not json") == NULL);

  M2pDeltaCodec *codec = m2p_delta_codec_new("[[\"x\",{\"step\":0.25}],[\"hp\",\"int\"]]");
  size_t len = 0;
  uint8_t *bytes = m2p_delta_encode(codec, "{\"tick\":7,\"update\":[[3,{\"x\":1.25,\"hp\":90}]]}", &len);
  CHECK(bytes && len == 11);
  char *back = m2p_delta_decode(codec, bytes, len);
  CHECK(back && strcmp(back, "{\"tick\":7,\"update\":[[3,{\"hp\":90,\"x\":1.25}]]}") == 0);
  m2p_string_free(back);
  m2p_bytes_free(bytes, len);
  const uint8_t hostile[] = {1, 0xff, 0xff, 0x03};
  CHECK(m2p_delta_decode(codec, hostile, sizeof hostile) == NULL);
  m2p_delta_codec_free(codec);
  CHECK(m2p_sector_owner(512, 512, 64, 0, 65, 10, 2) == 0 && m2p_sector_owner(512, 512, 64, 0, 70, 10, 2) == 1);
  printf("mesh2play %s C ABI OK (first rng value %u)\n", m2p_version(), first);
  return 0;
}
