// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/core`: deterministic building blocks used by every other Mesh2Play package.
 * @packageDocumentation
 */
export { VERSION } from './version';
export { Rng, seedFrom } from './rng';
export { BP, clamp, floorDiv, applyBp, isqrt, ipow } from './math';
export { dmath, engineMark } from './dmath';
export { plain } from './plain';
export { EventBus } from './events';
export { FixedLoop, runLoop, type FixedLoopOptions } from './loop';
export { canonicalJson, fnv1a, hashState, type Serializable } from './hash';
export { toHex, fromHex, toBase64, toBase64Url, fromBase64 } from './encoding';
export { rollDrops, type DropTable, type Drop } from './drops';
export { rendezvous, twoChoices } from './choose';
export { HybridClock, type Hlc } from './clock';
