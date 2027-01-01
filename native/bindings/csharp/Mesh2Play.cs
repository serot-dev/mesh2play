// Mesh2Play — developed by Serot.Dev — MIT License
// Mesh2Play native core — C# bindings for Unity, Godot (.NET) and any .NET game.
// Bit-compatible with the TypeScript packages: same random sequences, hashes,
// Ed25519 signatures, receipts and attempt chains.
//
// Unity: put the native library in Assets/Plugins/<platform>/ (mesh2play_core.dll,
// libmesh2play_core.so, libmesh2play_core.dylib; on iOS use the static library
// and set Mesh2Play.Native.Lib to "__Internal").
// Godot 4 (.NET): place the library next to the project and add it to the export presets.

using System;
using System.Runtime.InteropServices;
using System.Text;

namespace Mesh2Play
{
    /// <summary>The Mesh2Play release these bindings belong to. Developed by Serot.Dev.</summary>
    public static class Mesh2PlayInfo
    {
        public const string Version = "0.5.1";
    }

    /// <summary>Raw P/Invoke declarations. Prefer the wrappers below.</summary>
    internal static class Native
    {
#if UNITY_IOS && !UNITY_EDITOR
        internal const string Lib = "__Internal";
#else
        internal const string Lib = "mesh2play_core";
#endif

        [DllImport(Lib)] internal static extern IntPtr m2p_version();
        [DllImport(Lib)] internal static extern IntPtr m2p_last_error();
        [DllImport(Lib)] internal static extern void m2p_string_free(IntPtr s);

        [DllImport(Lib)] internal static extern RngHandle m2p_rng_new(uint seed);
        [DllImport(Lib)] internal static extern uint m2p_seed_from(byte[] partsJson);
        [DllImport(Lib)] internal static extern RngHandle m2p_sealed_rng(byte[] seedHex, byte[] labelsJson);
        [DllImport(Lib)] internal static extern void m2p_rng_free(IntPtr rng);
        [DllImport(Lib)] internal static extern uint m2p_rng_next(RngHandle rng);
        [DllImport(Lib)] internal static extern long m2p_rng_int(RngHandle rng, long min, long max);
        [DllImport(Lib)] internal static extern int m2p_rng_chance(RngHandle rng, uint bp);
        [DllImport(Lib)] internal static extern void m2p_rng_get_state(RngHandle rng, [Out] uint[] state);
        [DllImport(Lib)] internal static extern void m2p_rng_set_state(RngHandle rng, uint[] state);

        [DllImport(Lib)] internal static extern IntPtr m2p_canonical_json(byte[] json);
        [DllImport(Lib)] internal static extern IntPtr m2p_hash_value(byte[] json);
        [DllImport(Lib)] internal static extern uint m2p_hash_state(byte[] json);

        [DllImport(Lib)] internal static extern IntPtr m2p_generate_key_pair();
        [DllImport(Lib)] internal static extern IntPtr m2p_public_key_of(byte[] secretHex);
        [DllImport(Lib)] internal static extern IntPtr m2p_sign_value(byte[] secretHex, byte[] json);
        [DllImport(Lib)] internal static extern int m2p_verify_value(byte[] publicHex, byte[] json, byte[] sigHex);

        [DllImport(Lib)] internal static extern IntPtr m2p_receipt_id(byte[] receiptJson);
        [DllImport(Lib)] internal static extern IntPtr m2p_merkle_root(byte[] valuesJson);
        [DllImport(Lib)] internal static extern IntPtr m2p_batch_header(byte[] receiptsJson);
        [DllImport(Lib)] internal static extern IntPtr m2p_sign_batch(byte[] secretHex, byte[] nodeHex, byte[] receiptsJson);

        [DllImport(Lib)] internal static extern ChainHandle m2p_attempt_new(byte[] checkpoint);
        [DllImport(Lib)] internal static extern ChainHandle m2p_attempt_from_json(byte[] logJson);
        [DllImport(Lib)] internal static extern void m2p_attempt_free(IntPtr chain);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_append(ChainHandle chain, long tick, byte[] actionJson, byte[] stateHash);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_head(ChainHandle chain);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_to_json(ChainHandle chain);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_sync_request(ChainHandle chain);

        [DllImport(Lib)] internal static extern CodecHandle m2p_delta_codec_new(byte[] schemaJson);
        [DllImport(Lib)] internal static extern void m2p_delta_codec_free(IntPtr codec);
        [DllImport(Lib)] internal static extern IntPtr m2p_delta_encode(CodecHandle codec, byte[] packetJson, out UIntPtr len);
        [DllImport(Lib)] internal static extern IntPtr m2p_delta_decode(CodecHandle codec, byte[] bytes, UIntPtr len);
        [DllImport(Lib)] internal static extern void m2p_bytes_free(IntPtr bytes, UIntPtr len);

        /// <summary>NUL-terminated UTF-8 bytes (null stays null).</summary>
        internal static byte[] U8(string s) => s == null ? null : Encoding.UTF8.GetBytes(s + "\0");

        internal static string PtrToString(IntPtr p)
        {
            if (p == IntPtr.Zero) return null;
            int len = 0;
            while (Marshal.ReadByte(p, len) != 0) len++;
            var bytes = new byte[len];
            Marshal.Copy(p, bytes, 0, len);
            return Encoding.UTF8.GetString(bytes);
        }

        internal static Mesh2PlayException Error() => new Mesh2PlayException(PtrToString(m2p_last_error()) ?? "unknown error");

        /// <summary>A new handle, or what went wrong.</summary>
        internal static T Made<T>(T handle) where T : SafeHandle => handle.IsInvalid ? throw Error() : handle;

        /// <summary>A number whose 0 may be an error.</summary>
        internal static uint Checked(uint n) => n == 0 && m2p_last_error() != IntPtr.Zero ? throw Error() : n;

        /// <summary>Takes ownership of a returned string: copies it, frees it, throws on NULL.</summary>
        internal static string Take(IntPtr p)
        {
            if (p == IntPtr.Zero) throw Error();
            try { return PtrToString(p); } finally { m2p_string_free(p); }
        }
    }

    public sealed class Mesh2PlayException : Exception
    {
        public Mesh2PlayException(string message) : base(message) { }
    }

    /// <summary>
    /// What the native side made, freed once and never while a call is using it (with a bare pointer the
    /// garbage collector could free it in the middle of its last call). Using it after Dispose throws.
    /// </summary>
    internal abstract class NativeHandle : SafeHandle
    {
        protected NativeHandle() : base(IntPtr.Zero, true) { }
        public override bool IsInvalid => handle == IntPtr.Zero;
    }
    internal sealed class RngHandle : NativeHandle
    {
        protected override bool ReleaseHandle() { Native.m2p_rng_free(handle); return true; }
    }
    internal sealed class ChainHandle : NativeHandle
    {
        protected override bool ReleaseHandle() { Native.m2p_attempt_free(handle); return true; }
    }
    internal sealed class CodecHandle : NativeHandle
    {
        protected override bool ReleaseHandle() { Native.m2p_delta_codec_free(handle); return true; }
    }

    /// <summary>Deterministic SFC32 generator, identical to <c>Rng</c> in TypeScript.</summary>
    public sealed class Rng : IDisposable
    {
        private readonly RngHandle _h;
        private Rng(RngHandle h) => _h = Native.Made(h);
        public Rng(uint seed) : this(Native.m2p_rng_new(seed)) { }

        /// <summary>Generator for a hub-sealed loot seed (<c>sealedRng</c>). Labels as a JSON array, e.g. "[\"boss\",7]".</summary>
        public static Rng Sealed(string seedHex, string labelsJson = "[]") => new Rng(Native.m2p_sealed_rng(Native.U8(seedHex), Native.U8(labelsJson)));

        /// <summary><c>seedFrom(...parts)</c>; parts as a JSON array, e.g. "[\"boss\",7]".</summary>
        public static uint SeedFrom(string partsJson) => Native.Checked(Native.m2p_seed_from(Native.U8(partsJson)));

        public uint Next() => Native.m2p_rng_next(_h);
        /// <summary>Integer in [min, max], both inclusive; at most 2^32 values apart.</summary>
        public long Int(long min, long max)
        {
            ulong span = min <= max ? unchecked((ulong)(max - min)) : unchecked((ulong)(min - max));
            if (span >= 1UL << 32) throw new ArgumentOutOfRangeException(nameof(max), "range larger than 2^32");
            return Native.m2p_rng_int(_h, min, max);
        }
        /// <summary>True with probability bp/10000.</summary>
        public bool Chance(uint basisPoints) => Native.m2p_rng_chance(_h, basisPoints) != 0;

        public uint[] State
        {
            get { var s = new uint[4]; Native.m2p_rng_get_state(_h, s); return s; }
            set
            {
                // The native side reads exactly 4 words: a shorter array was read past its end.
                if (value == null || value.Length != 4) throw new ArgumentException("the state is 4 numbers", nameof(value));
                Native.m2p_rng_set_state(_h, value);
            }
        }

        public void Dispose() => _h.Dispose();
    }

    /// <summary>Hash-chained log of solo/offline actions (<c>AttemptChain</c>).</summary>
    public sealed class AttemptChain : IDisposable
    {
        private readonly ChainHandle _h;
        private AttemptChain(ChainHandle h) => _h = Native.Made(h);
        public AttemptChain(string checkpoint) : this(Native.m2p_attempt_new(Native.U8(checkpoint))) { }

        /// <summary>Restores a stored log; throws if any link was altered.</summary>
        public static AttemptChain FromJson(string logJson) => new AttemptChain(Native.m2p_attempt_from_json(Native.U8(logJson)));

        /// <summary>Appends an action (JSON) and returns the new head hash.</summary>
        public string Append(long tick, string actionJson, string stateHash = null) =>
            Native.Take(Native.m2p_attempt_append(_h, tick, Native.U8(actionJson), Native.U8(stateHash)));

        public string Head => Native.Take(Native.m2p_attempt_head(_h));
        public string ToJson() => Native.Take(Native.m2p_attempt_to_json(_h));
        /// <summary>Body for POST /v1/offline/sync.</summary>
        public string SyncRequest() => Native.Take(Native.m2p_attempt_sync_request(_h));

        public void Dispose() => _h.Dispose();
    }

    /// <summary>Binary replication packets, byte-for-byte the same as DeltaCodec in @mesh2play/verified.</summary>
    public sealed class DeltaCodec : IDisposable
    {
        private readonly CodecHandle _h;

        /// <param name="schemaJson">Ordered schema, e.g. <c>[["x",{"step":0.25}],["hp","int"]]</c>.</param>
        public DeltaCodec(string schemaJson) => _h = Native.Made(Native.m2p_delta_codec_new(Native.U8(schemaJson)));

        /// <summary>Packet JSON → bytes to send.</summary>
        public byte[] Encode(string packetJson)
        {
            var p = Native.m2p_delta_encode(_h, Native.U8(packetJson), out var len);
            if (p == IntPtr.Zero) throw Native.Error();
            var bytes = new byte[(int)len];
            Marshal.Copy(p, bytes, 0, bytes.Length);
            Native.m2p_bytes_free(p, len);
            return bytes;
        }

        /// <summary>Received bytes → packet JSON. Throws on malformed or hostile input.</summary>
        public string Decode(byte[] bytes) => Native.Take(Native.m2p_delta_decode(_h, bytes ?? throw new ArgumentNullException(nameof(bytes)), (UIntPtr)bytes.Length));

        public void Dispose() => _h.Dispose();
    }

    public static class Core
    {
        public static string Version => Native.PtrToString(Native.m2p_version());

        public static string CanonicalJson(string json) => Native.Take(Native.m2p_canonical_json(Native.U8(json)));
        public static string HashValue(string json) => Native.Take(Native.m2p_hash_value(Native.U8(json)));
        public static uint HashState(string json) => Native.Checked(Native.m2p_hash_state(Native.U8(json)));

        /// <summary>Returns {"publicKey":…,"secretKey":…}. Keep the secret key on the device.</summary>
        public static string GenerateKeyPair() => Native.Take(Native.m2p_generate_key_pair());
        public static string PublicKeyOf(string secretHex) => Native.Take(Native.m2p_public_key_of(Native.U8(secretHex)));
        public static string SignValue(string secretHex, string json) => Native.Take(Native.m2p_sign_value(Native.U8(secretHex), Native.U8(json)));
        public static bool VerifyValue(string publicHex, string json, string sigHex) =>
            Native.m2p_verify_value(Native.U8(publicHex), Native.U8(json), Native.U8(sigHex)) == 1;

        public static string ReceiptId(string receiptJson) => Native.Take(Native.m2p_receipt_id(Native.U8(receiptJson)));
        public static string MerkleRoot(string valuesJson) => Native.Take(Native.m2p_merkle_root(Native.U8(valuesJson)));
        public static string BatchHeader(string receiptsJson) => Native.Take(Native.m2p_batch_header(Native.U8(receiptsJson)));
        /// <summary>{"node":…,"sig":…} for POST /v1/receipts/batch.</summary>
        public static string SignBatch(string secretHex, string nodeHex, string receiptsJson) =>
            Native.Take(Native.m2p_sign_batch(Native.U8(secretHex), Native.U8(nodeHex), Native.U8(receiptsJson)));
    }
}
