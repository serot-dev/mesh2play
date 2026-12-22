// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/world`: tile maps, terrain generation, area of interest,
 * pathfinding, voxels and fixed-point physics.
 * @packageDocumentation
 */
export { DIRS, dirTo, opposite, tileDist, stepDir } from './dirs';
export { TileMap, DEFAULT_LEGEND, type TileDef, type TileLegend } from './tilemap';
export { generateTerrain, inRect, type Rect, type TerrainOptions } from './mapgen';
export { AOIGrid, type AOIOptions, type VisibilityDiff } from './aoi';
export { findPath, greedyStep, type PathOptions } from './path';
export { VoxelWorld, CHUNK, chunkKey, chunksAround } from './voxels';
export { FixedPhysics, FX, toFx, fromFx, type Body, type PhysicsOptions } from './physics';
