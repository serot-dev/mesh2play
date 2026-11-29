// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Who may hurt whom: safe towns, PvE fields, PvP zones, guild wars and duels.
 * One pure function every peer and tribunal runs the same way, so a hit that
 * breaks the rules is simply rejected, and a kill that follows them is never
 * taken for cheating.
 */

/** What the ground allows. Your map decides it per tile or per sector. */
export type ZoneRule = 'safe' | 'pve' | 'pvp' | 'arena';

/** What the rules need to know about a fighter. */
export interface Combatant {
  id: string;
  /** Players and monsters (or NPCs). */
  kind: 'player' | 'npc';
  party?: string;
  guild?: string;
  /** Has opted into PvP (a flag, a "hostile" stance, a PK status). */
  pvpFlag?: boolean;
  /** Level, for an optional protection of low levels. */
  level?: number;
}

/** Options for PvP rules. */
export interface PvpOptions {
  /** Guilds at war with each other: `[['red', 'blue']]` — they may fight in 'pve' zones too. */
  wars?: readonly (readonly [string, string])[];
  /** Duels accepted: pairs of player ids who may fight anywhere but 'safe'. */
  duels?: readonly (readonly [string, string])[];
  /** In 'pvp' zones, only players who flagged themselves can be hurt (default false: everyone). */
  pvpNeedsFlag?: boolean;
  /** Players below this level cannot be hurt by players outside 'arena' (default 0: off). */
  protectBelow?: number;
  /** Friendly fire inside a party or guild (default false). */
  friendlyFire?: boolean;
}

const pair = (list: readonly (readonly [string, string])[] | undefined, a?: string, b?: string) =>
  !!a && !!b && !!list?.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/**
 * May `attacker` hurt `target` standing in `zone`? Monsters can always be hurt
 * outside 'safe', and always hurt players outside 'safe'.
 *
 * @example
 * ```ts
 * const zone: ZoneRule = map.isSafe(x, y) ? 'safe' : sector.pvp ? 'pvp' : 'pve';
 * if (!canHarm(hero, target, zone, { wars, duels })) return; // ignore the hit
 * ```
 */
export function canHarm(attacker: Combatant, target: Combatant, zone: ZoneRule, o: PvpOptions = {}): boolean {
  if (attacker.id === target.id || zone === 'safe') return false;
  if (attacker.kind === 'npc' || target.kind === 'npc') return true;
  const allies = (!!attacker.party && attacker.party === target.party) || (!!attacker.guild && attacker.guild === target.guild);
  if (allies && !o.friendlyFire && !pair(o.duels, attacker.id, target.id)) return false;
  if (zone === 'arena') return true;
  if (o.protectBelow && ((target.level ?? Infinity) < o.protectBelow || (attacker.level ?? Infinity) < o.protectBelow)) return false;
  if (pair(o.duels, attacker.id, target.id) || pair(o.wars, attacker.guild, target.guild)) return true;
  if (zone === 'pvp') return !o.pvpNeedsFlag || (!!target.pvpFlag && !!attacker.pvpFlag);
  return false; // 'pve': players do not hurt players
}
