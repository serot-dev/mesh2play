// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Quests and missions: data-driven objectives counted from your game's events.
 * State is plain JSON (save it with the character); rewards are yours to grant,
 * normally as a receipt (`kind: 'quest_done'`, or `transact` for items and gold).
 */

/** One objective: "kill 5 wolves", "bring 3 iron", "talk to the smith". */
export interface QuestObjective {
  /** Event it counts: 'kill', 'collect', 'talk', 'reach', 'win'… (yours). */
  event: string;
  /** What the event must be about ('wolf', 'iron', 'smith'); leave out for any. */
  target?: string;
  /** How many (default 1). */
  count?: number;
}

/** A quest definition: objectives, requirements and rewards. */
export interface QuestDef {
  id: string;
  objectives: QuestObjective[];
  /** Level required to accept it. */
  reqLevel?: number;
  /** Quests that must be completed first. */
  requires?: string[];
  /** Your own condition to accept it (a faction, an item, a time of day…). False → `'requirement'`. */
  canAccept?: (who: QuestTaker) => boolean;
  /** Can be done again after completing it (dailies). */
  repeatable?: boolean;
  /** Ticks to finish once accepted (timed quests); leave out for none. */
  timeLimit?: number;
  /** Free data for your game: reward, texts, giver… */
  meta?: Record<string, unknown>;
}

/** Serializable quest state of a character. */
export interface QuestState {
  /** Quests in progress → progress per objective and when they were accepted. */
  active: Record<string, { progress: number[]; since: number }>;
  /** Completed quests → times completed. */
  done: Record<string, number>;
}

/** Who accepts a quest: leave out what your game does not have; add anything for `canAccept`. */
export interface QuestTaker {
  level?: number;
  [extra: string]: unknown;
}

/** Why a quest action failed. */
export type QuestError = 'requirement' | 'unknown_quest' | 'already_active' | 'already_done' | 'req_level' | 'requires' | 'not_active' | 'not_finished' | 'expired';

/** Empty quest state for a new character. */
export const createQuestState = (): QuestState => ({ active: {}, done: {} });

const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

/**
 * Quest book: definitions + accept, progress and complete with every check.
 *
 * @example
 * ```ts
 * const quests = new QuestBook().define({ id: 'wolves', objectives: [{ event: 'kill', target: 'wolf', count: 5 }] });
 * quests.accept(hero.quests, 'wolves', { level: hero.level }, tick);
 * quests.record(hero.quests, 'kill', 'wolf', 1, tick);   // from your combat system
 * if (!quests.complete(hero.quests, 'wolves', tick)) giveReward('wolves');
 * ```
 */
export class QuestBook {
  private defs = new Map<string, QuestDef>();

  define(def: QuestDef): this {
    if (this.defs.has(def.id)) throw new Error(`Duplicate quest: "${def.id}"`);
    if (def.id === '__proto__' || def.objectives.length === 0) throw new Error(`Invalid quest: "${def.id}"`);
    this.defs.set(def.id, def);
    return this;
  }

  get(id: string): QuestDef {
    const d = this.defs.get(id);
    if (!d) throw new Error(`Unknown quest: "${id}"`);
    return d;
  }

  /** Why a quest cannot be accepted now, or null. */
  canAccept(state: QuestState, id: string, who: QuestTaker = {}): QuestError | null {
    const def = this.defs.get(id);
    if (!def) return 'unknown_quest';
    if (own(state.active, id)) return 'already_active';
    if (own(state.done, id) && !def.repeatable) return 'already_done';
    if (def.reqLevel && (who.level ?? 0) < def.reqLevel) return 'req_level';
    if (def.requires?.some((r) => !own(state.done, r))) return 'requires';
    if (def.canAccept && !def.canAccept(who)) return 'requirement';
    return null;
  }

  accept(state: QuestState, id: string, who: QuestTaker, tick: number): QuestError | null {
    const err = this.canAccept(state, id, who);
    if (err) return err;
    state.active[id] = { progress: this.get(id).objectives.map(() => 0), since: tick };
    return null;
  }

  /** Counts an event for every active quest that wants it. Returns the quests that just became finished. */
  record(state: QuestState, event: string, target: string | undefined, amount = 1, tick = 0): string[] {
    const finished: string[] = [];
    const n = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0; // NaN would leave the quest stuck
    for (const [id, q] of Object.entries(state.active)) {
      const def = this.defs.get(id);
      if (!def || this.expired(def, q.since, tick)) continue;
      const was = this.isFinished(state, id);
      def.objectives.forEach((o, i) => {
        if (o.event === event && (o.target === undefined || o.target === target)) q.progress[i] = Math.min(o.count ?? 1, (q.progress[i] ?? 0) + n);
      });
      if (!was && this.isFinished(state, id)) finished.push(id);
    }
    return finished;
  }

  isFinished(state: QuestState, id: string): boolean {
    const q = own(state.active, id);
    const def = this.defs.get(id);
    return !!q && !!def && def.objectives.every((o, i) => (q.progress[i] ?? 0) >= (o.count ?? 1));
  }

  /** Hands the quest in. Null on success: grant the reward then. */
  complete(state: QuestState, id: string, tick: number): QuestError | null {
    const q = own(state.active, id);
    const def = this.defs.get(id);
    if (!def) return 'unknown_quest';
    if (!q) return 'not_active';
    if (this.expired(def, q.since, tick)) return 'expired';
    if (!this.isFinished(state, id)) return 'not_finished';
    delete state.active[id];
    state.done[id] = (own(state.done, id) ?? 0) + 1;
    return null;
  }

  abandon(state: QuestState, id: string): void {
    delete state.active[id];
  }

  private expired(def: QuestDef, since: number, tick: number): boolean {
    return def.timeLimit !== undefined && tick > since + def.timeLimit;
  }
}
