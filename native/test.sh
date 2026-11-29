#!/usr/bin/env bash
# Tests the native core: Rust vs TypeScript vectors, the C ABI and (if .NET is installed) the C# bindings.
set -euo pipefail
cd "$(dirname "$0")"
npx tsx vectors.ts                      # regenerate vectors from the TypeScript reference
(cd core && cargo test --release --quiet && cargo build --release --quiet && cargo build --release --quiet --example delta_fuzz)
npx tsx fuzz-delta.ts                   # TypeScript and Rust decode hostile packets identically
gcc -O2 -I core/include bindings/c/smoke.c -L core/target/release -lmesh2play_core -o /tmp/m2p-smoke
LD_LIBRARY_PATH=core/target/release DYLD_LIBRARY_PATH=core/target/release /tmp/m2p-smoke
if command -v dotnet >/dev/null; then
  OUT=$(mktemp -d)
  REF=$(ls -d "$(dirname "$(readlink -f "$(command -v dotnet)")")"/packs/Microsoft.NETCore.App.Ref/*/ref/net8.0 | tail -1)
  CSC=$(ls "$(dirname "$(readlink -f "$(command -v dotnet)")")"/sdk/*/Roslyn/bincore/csc.dll | tail -1)
  RT=$(basename "$(ls -d "$(dirname "$(readlink -f "$(command -v dotnet)")")"/shared/Microsoft.NETCore.App/8.* | tail -1)")
  dotnet "$CSC" -nologo -out:"$OUT/example.dll" $(for f in "$REF"/*.dll; do printf -- "-r:%s " "$f"; done) bindings/csharp/Example.cs bindings/csharp/Mesh2Play.cs
  printf '{"runtimeOptions":{"tfm":"net8.0","framework":{"name":"Microsoft.NETCore.App","version":"%s"}}}' "$RT" > "$OUT/example.runtimeconfig.json"
  cp core/target/release/libmesh2play_core.* "$OUT/" 2>/dev/null || true
  (cd "$OUT" && dotnet example.dll)
fi
