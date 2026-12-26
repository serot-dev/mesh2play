// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/game`: optional helpers for games, with no network inside, so games for one player can
 * use them too: rules (stats, items, inventory, combat, loot, quests…), maps (terrain, paths, areas
 * of interest, voxels, fixed-point physics) and an entity-component-system.
 * @packageDocumentation
 */

export { sumStats, statsAtLevel, applyModifiers, type Stats, type Modifier } from './rules/stats';
export { Registry } from './rules/registry';
export { ItemSchema, createItemRegistry, useItem, type ItemDef, type ItemRegistry, type Healable, type UseError } from './rules/items';
export {
  Inventory, createInventory, counterUid,
  type ItemStack, type InventoryData, type UidSource, type InventoryOptions,
} from './rules/inventory';
export {
  canEquip, equipFromInventory, equipItem, checkLoadout, slotsOf, unequipToInventory, equipmentStats,
  type EquipmentData, type EquipError, type Wearer,
} from './rules/equipment';
export {
  attack, hitChanceBp, damageType, PHYSICAL, MAGIC, SPIRIT,
  type HitResult, type HitTuning, type AttackKind, type AttackOptions,
} from './rules/combat';
export { rollDrops, DropTableSchema, type DropTable, type Drop } from './rules/drops';
export { distributeLoot, lootGrants, canSee, canPickUp, pickUpError, pickedUp, type LootPlan, type LootParticipant, type LootAssign, type LootRule, type LootAward, type LootResult, type GroundDrop } from './rules/loot';
export { ExpTable } from './rules/progression';
export { EffectBook, type EffectDef, type ActiveEffect, type StackMode } from './rules/effects';
export {
  SkillBook, createSkillState,
  type SkillDef, type SkillState, type SkillError, type SkillTarget, type Caster, type Learner,
} from './rules/skills';
export { QuestBook, createQuestState, type QuestTaker, type QuestDef, type QuestObjective, type QuestState, type QuestError } from './rules/quests';
export { EventCalendar, type EventDef, type ActiveEvent } from './rules/events';
export { canHarm, type ZoneRule, type Combatant, type PvpOptions } from './rules/pvp';
export { craft, craftable, type CraftRecipe, type CraftError } from './rules/crafting';
export { formatMoney, parseMoney, splitMoney, type MoneyFormat } from './rules/money';
export { DIRS, dirTo, opposite, tileDist, stepDir } from './world/dirs';
export { TileMap, DEFAULT_LEGEND, type TileDef, type TileLegend } from './world/tilemap';
export { generateTerrain, inRect, type Rect, type TerrainOptions } from './world/mapgen';
export { AOIGrid, type AOIOptions, type VisibilityDiff } from './world/aoi';
export { findPath, greedyStep, type PathOptions } from './world/path';
export { VoxelWorld, CHUNK, chunkKey, chunksAround } from './world/voxels';
export { FixedPhysics, FX, toFx, fromFx, type Body, type PhysicsOptions } from './world/physics';
export { defineComponent, type ComponentType, type Data } from './ecs/component';
export { World, type Entity, type System, type WorldSnapshot, type WorldOptions, type ComponentTuple } from './ecs/world';
