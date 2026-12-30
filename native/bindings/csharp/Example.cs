// Mesh2Play — developed by Serot.Dev — MIT License
using System;
using Mesh2Play;
// Smoke test of the C# bindings (also a usage example).
class P {
  static int Fail(string m) { Console.WriteLine("FAIL " + m); return 1; }
  static int Main() {
    using var r = new Rng(42);
    if (r.Next() != 1097915203u) return Fail("rng");
    var sk = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";
    var pk = Core.PublicKeyOf(sk);
    var sig = Core.SignValue(sk, "{\"gold\":10}");
    if (!Core.VerifyValue(pk, "{\"gold\":10}", sig) || Core.VerifyValue(pk, "{\"gold\":11}", sig)) return Fail("sig");
    if (Core.CanonicalJson("{\"b\":1,\"a\":\"ñ\"}") != "{\"a\":\"ñ\",\"b\":1}") return Fail("canon");
    using var c = new AttemptChain("cp-genesis");
    c.Append(1, "{\"move\":\"n\"}");
    try { c.Append(0, "{}"); return Fail("tick"); } catch (Mesh2PlayException) { }
    using var codec = new DeltaCodec("[[\"x\",{\"step\":0.25}],[\"hp\",\"int\"]]");
    var bytes = codec.Encode("{\"tick\":7,\"update\":[[3,{\"x\":1.25,\"hp\":90}]]}");
    if (codec.Decode(bytes) != "{\"tick\":7,\"update\":[[3,{\"hp\":90,\"x\":1.25}]]}") return Fail("delta " + codec.Decode(bytes));
    try { codec.Decode(new byte[] { 1, 0xff, 0xff, 0x03 }); return Fail("hostile"); } catch (Mesh2PlayException) { }
    try { Core.HashState("{not json"); return Fail("the hash of nothing"); } catch (Mesh2PlayException) { }
    if (Core.HashState("{\"a\":1}") == 0) return Fail("hash");
    var gone = new Rng(1);
    gone.Dispose();
    try { gone.Next(); return Fail("used after Dispose"); } catch (ObjectDisposedException) { }
    // Never disposed, its last call under way when the garbage collector runs.
    for (int i = 0; i < 2000; i++) { new Rng((uint)i).Next(); if (i % 100 == 0) { GC.Collect(); GC.WaitForPendingFinalizers(); } }
    using var s = Rng.Sealed(new string('a', 2).Replace("aa", "ab") + string.Concat(System.Linq.Enumerable.Repeat("ab", 31)), "[\"boss\",7]");
    Console.WriteLine($"C# binding OK — core {Core.Version}, sealed roll {s.Int(1, 1000)}, head {c.Head.Substring(0, 12)}…");
    return 0;
  }
}
