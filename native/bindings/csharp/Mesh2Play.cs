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
        public const string Version = "0.4.0";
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

        [DllImport(Lib)] internal static extern IntPtr m2p_rng_new(uint seed);
        [DllImport(Lib)] internal static extern uint m2p_seed_from(byte[] partsJson);
        [DllImport(Lib)] internal static extern IntPtr m2p_sealed_rng(byte[] seedHex, byte[] labelsJson);
        [DllImport(Lib)] internal static extern void m2p_rng_free(IntPtr rng);
        [DllImport(Lib)] internal static extern uint m2p_rng_next(IntPtr rng);
        [DllImport(Lib)] internal static extern long m2p_rng_int(IntPtr rng, long min, long max);
        [DllImport(Lib)] internal static extern int m2p_rng_chance(IntPtr rng, uint bp);
        [DllImport(Lib)] internal static extern void m2p_rng_get_state(IntPtr rng, [Out] uint[] state);
        [DllImport(Lib)] internal static extern void m2p_rng_set_state(IntPtr rng, uint[] state);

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

        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_new(byte[] checkpoint);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_from_json(byte[] logJson);
        [DllImport(Lib)] internal static extern void m2p_attempt_free(IntPtr chain);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_append(IntPtr chain, long tick, byte[] actionJson, byte[] stateHash);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_head(IntPtr chain);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_to_json(IntPtr chain);
        [DllImport(Lib)] internal static extern IntPtr m2p_attempt_sync_request(IntPtr chain);

        [DllImport(Lib)] internal static extern IntPtr m2p_delta_codec_new(byte[] schemaJson);
        [DllImport(Lib)] internal static extern void m2p_delta_codec_free(IntPtr codec);
        [DllImport(Lib)] internal static extern IntPtr m2p_delta_encode(IntPtr codec, byte[] packetJson, out UIntPtr len);
        [DllImport(Lib)] internal static extern IntPtr m2p_delta_decode(IntPtr codec, byte[] bytes, UIntPtr len);
        [DllImport(Lib)] internal static extern void m2p_bytes_free(IntPtr bytes, UIntPtr len);
        [DllImport(Lib)] internal static extern long m2p_sector_of(double width, double height, double size, double x, double y);
        [DllImport(Lib)] internal static extern long m2p_sector_owner(double width, double height, double size, long current, double x, double y, double margin);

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

        /// <summary>Takes ownership of a returned string: copies it, frees it, throws on NULL.</summary>
        internal static string Take(IntPtr p)
        {
            if (p == IntPtr.Zero) throw new Mesh2PlayException(PtrToString(m2p_last_error()) ?? "unknown error");
            try { return PtrToString(p); } finally { m2p_string_free(p); }
        }
    }

    public sealed class Mesh2PlayException : Exception
    {
        public Mesh2PlayException(string message) : base(message) { }
    }

    /// <summary>Deterministic SFC32 generator, identical to <c>Rng</c> in TypeScript.</summary>
    public sealed class Rng : IDisposable
    {
        private IntPtr _h;
        private Rng(IntPtr h)
        {
            if (h == IntPtr.Zero) throw new Mesh2PlayException(Native.PtrToString(Native.m2p_last_error()) ?? "rng");
            _h = h;
        }
        public Rng(uint seed) : this(Native.m2p_rng_new(seed)) { }

        /// <summary>Generator for a hub-sealed loot seed (<c>sealedRng</c>). Labels as a JSON array, e.g. "[\"boss\",7]".</summary>
        public static Rng Sealed(string seedHex, string labelsJson = "[]") => new Rng(Native.m2p_sealed_rng(Native.U8(seedHex), Native.U8(labelsJson)));

        /// <summary><c>seedFrom(...parts)</c>; parts as a JSON array, e.g. "[\"boss\",7]".</summary>
        public static uint SeedFrom(string partsJson) => Native.m2p_seed_from(Native.U8(partsJson));

        private IntPtr H => _h != IntPtr.Zero ? _h : throw new ObjectDisposedException(nameof(Rng));

        public uint Next() => Native.m2p_rng_next(H);
        /// <summary>Integer in [min, max], both inclusive; at most 2^32 values apart.</summary>
        public long Int(long min, long max)
        {
            ulong span = min <= max ? unchecked((ulong)(max - min)) : unchecked((ulong)(min - max));
            if (span >= 1UL << 32) throw new ArgumentOutOfRangeException(nameof(max), "range larger than 2^32");
            return Native.m2p_rng_int(H, min, max);
        }
        /// <summary>True with probability bp/10000.</summary>
        public bool Chance(uint basisPoints) => Native.m2p_rng_chance(H, basisPoints) != 0;

        public uint[] State
        {
            get { var s = new uint[4]; Native.m2p_rng_get_state(H, s); return s; }
            set
            {
                // The native side reads exactly 4 words: a shorter array was read past its end.
                if (value == null || value.Length != 4) throw new ArgumentException("the state is 4 numbers", nameof(value));
                Native.m2p_rng_set_state(H, value);
            }
        }

        public void Dispose()
        {
            if (_h != IntPtr.Zero) { Native.m2p_rng_free(_h); _h = IntPtr.Zero; }
            GC.SuppressFinalize(this);
        }
        ~Rng() { Dispose(); }
    }

    /// <summary>Hash-chained log of solo/offline actions (<c>AttemptChain</c>).</summary>
    public sealed class AttemptChain : IDisposable
    {
        private IntPtr _h;
        private AttemptChain(IntPtr h)
        {
            if (h == IntPtr.Zero) throw new Mesh2PlayException(Native.PtrToString(Native.m2p_last_error()) ?? "attempt chain");
            _h = h;
        }
        public AttemptChain(string checkpoint) : this(Native.m2p_attempt_new(Native.U8(checkpoint))) { }

        /// <summary>Restores a stored log; throws if any link was altered.</summary>
        public static AttemptChain FromJson(string logJson) => new AttemptChain(Native.m2p_attempt_from_json(Native.U8(logJson)));

        /// <summary>Appends an action (JSON) and returns the new head hash.</summary>
        private IntPtr H => _h != IntPtr.Zero ? _h : throw new ObjectDisposedException(nameof(AttemptChain));

        public string Append(long tick, string actionJson, string stateHash = null) =>
            Native.Take(Native.m2p_attempt_append(H, tick, Native.U8(actionJson), Native.U8(stateHash)));

        public string Head => Native.Take(Native.m2p_attempt_head(H));
        public string ToJson() => Native.Take(Native.m2p_attempt_to_json(H));
        /// <summary>Body for POST /v1/offline/sync.</summary>
        public string SyncRequest() => Native.Take(Native.m2p_attempt_sync_request(H));

        public void Dispose()
        {
            if (_h != IntPtr.Zero) { Native.m2p_attempt_free(_h); _h = IntPtr.Zero; }
            GC.SuppressFinalize(this);
        }
        ~AttemptChain() { Dispose(); }
    }

    /// <summary>Binary replication packets, byte-for-byte the same as DeltaCodec in @mesh2play/sync.</summary>
    public sealed class DeltaCodec : IDisposable
    {
        private IntPtr _h;

        /// <param name="schemaJson">Ordered schema, e.g. <c>[["x",{"step":0.25}],["hp","int"]]</c>.</param>
        public DeltaCodec(string schemaJson)
        {
            _h = Native.m2p_delta_codec_new(Native.U8(schemaJson));
            if (_h == IntPtr.Zero) throw new Mesh2PlayException(Native.PtrToString(Native.m2p_last_error()));
        }

        private IntPtr H => _h != IntPtr.Zero ? _h : throw new ObjectDisposedException(nameof(DeltaCodec));

        /// <summary>Packet JSON → bytes to send.</summary>
        public byte[] Encode(string packetJson)
        {
            var p = Native.m2p_delta_encode(H, Native.U8(packetJson), out var len);
            if (p == IntPtr.Zero) throw new Mesh2PlayException(Native.PtrToString(Native.m2p_last_error()));
            var bytes = new byte[(int)len];
            Marshal.Copy(p, bytes, 0, bytes.Length);
            Native.m2p_bytes_free(p, len);
            return bytes;
        }

        /// <summary>Received bytes → packet JSON. Throws on malformed or hostile input.</summary>
        public string Decode(byte[] bytes) => Native.Take(Native.m2p_delta_decode(H, bytes ?? throw new ArgumentNullException(nameof(bytes)), (UIntPtr)bytes.Length));

        public void Dispose()
        {
            if (_h != IntPtr.Zero) { Native.m2p_delta_codec_free(_h); _h = IntPtr.Zero; }
            GC.SuppressFinalize(this);
        }
        ~DeltaCodec() { Dispose(); } // the other handles had one; a codec never disposed leaked

    }

    /// <summary>Sectors with sticky ownership, the same as SectorGrid in @mesh2play/world.</summary>
    public readonly struct SectorGrid
    {
        public readonly double Width, Height, Size;
        public SectorGrid(double width, double height, double size) { Width = width; Height = height; Size = size; }
        /// <summary>Sector of (x, y); throws if the grid's sizes are not finite and > 0.</summary>
        public long SectorOf(double x, double y) => Checked(Native.m2p_sector_of(Width, Height, Size, x, y));
        /// <summary>Changes owner only once the entity is <paramref name="margin"/> tiles inside another sector (current = -1: none).</summary>
        public long OwnerOf(long current, double x, double y, double margin = 2) => Checked(Native.m2p_sector_owner(Width, Height, Size, current, x, y, margin));
        private static long Checked(long s) => s >= 0 ? s : throw new Mesh2PlayException(Native.PtrToString(Native.m2p_last_error()) ?? "sector grid");
    }

    public static class Core
    {
        public static string Version => Native.PtrToString(Native.m2p_version());

        public static string CanonicalJson(string json) => Native.Take(Native.m2p_canonical_json(Native.U8(json)));
        public static string HashValue(string json) => Native.Take(Native.m2p_hash_value(Native.U8(json)));
        public static uint HashState(string json) => Native.m2p_hash_state(Native.U8(json));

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
