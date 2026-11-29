// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/rules`: deterministic, data-driven RPG rules.
 * @packageDocumentation
 */
export { sumStats, statsAtLevel, applyModifiers, type Stats, type Modifier } from './stats';
export { Registry } from './registry';
export { ItemSchema, createItemRegistry, type ItemDef, type ItemRegistry } from './items';
export {
  Inventory, createInventory, counterUid,
  type ItemStack, type InventoryData, type UidSource,
} from './inventory';
export {
  canEquip, equipFromInventory, equipItem, checkLoadout, slotsOf, unequipToInventory, equipmentStats,
  type EquipmentData, type EquipError, type Wearer,
} from './equipment';
export {
  attack, hitChanceBp, damageType, PHYSICAL, MAGIC, SPIRIT,
  type HitResult, type HitTuning, type AttackKind, type AttackOptions,
} from './combat';
export { rollDrops, DropTableSchema, type DropTable, type Drop } from './drops';
export { distributeLoot, lootGrants, canSee, canPickUp, pickUpError, pickedUp, type LootPlan, type LootParticipant, type LootAssign, type LootRule, type LootAward, type LootResult, type GroundDrop } from './loot';
export { ExpTable } from './progression';
export { EffectBook, type EffectDef, type ActiveEffect, type StackMode } from './effects';
export {
  SkillBook, createSkillState,
  type SkillDef, type SkillState, type SkillError, type SkillTarget, type Caster,
} from './skills';
export { useItem, type Healable, type UseError } from './items';
export { QuestBook, createQuestState, type QuestTaker, type QuestDef, type QuestObjective, type QuestState, type QuestError } from './quests';
export { EventCalendar, type EventDef, type ActiveEvent } from './events';
export { canHarm, type ZoneRule, type Combatant, type PvpOptions } from './pvp';
export { type InventoryOptions } from './inventory';
export { type Learner } from './skills';
export { craft, craftable, type CraftRecipe, type CraftError } from './crafting';
export { formatMoney, parseMoney, splitMoney, type MoneyFormat } from './money';
