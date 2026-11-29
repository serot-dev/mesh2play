// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/sdk`: a single entry point (`Mesh2Play.create`) with safe
 * defaults on top of the modular packages, plus asset integrity tools.
 * @packageDocumentation
 */
export { Mesh2Play, MemoryStore, type GameOptions, type KeyValueStore, type StoreLike, type WebStorageLike } from './game';
export { buildManifest, verifyAsset, AssetLoader, type AssetEntry, type AssetManifest, type AssetLoaderOptions } from './assets';
export { needsUpdate } from './version';
export { VERSION } from '@mesh2play/core';
