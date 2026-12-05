// Mesh2Play — developed by Serot.Dev — MIT License
// The player's profile, kept in the hub's cloud save so it follows the account to any device: the
// body and colour last chosen, the player's record (races, wins, coins, best time per circuit), the
// colours bought and the best place per body and circuit (for the medal colours).
import { BODY_IDS, type BodyId } from '../rules/bodies';
import { checkLoadout, isTrackId, type Loadout } from '../rules/room';
import { canWear, readOwned, readPodium, type Wardrobe } from '../rules/skins';

export interface Profile extends Loadout, Wardrobe {
  races: number;
  wins: number;
  /** Coins to spend in the shop (won racing, less what was bought). */
  coins: number;
  /** Best time per circuit, in ticks. */
  best: Record<string, number>;
}

/** A new player's profile. */
export const newProfile = (): Profile => ({
  body: BODY_IDS[0],
  palette: 0,
  races: 0,
  wins: 0,
  coins: 0,
  best: {},
  owned: [],
  podium: {},
});

const count = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);

/**
 * Reads a profile from the cloud save. Anything missing or broken (an old version, a hand-edited
 * save) falls back to the default for that field instead of failing.
 */
export function readProfile(data: unknown): Profile {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const p = newProfile();
  p.races = count(d.races);
  p.wins = count(d.wins);
  p.coins = count(d.coins);
  p.owned = readOwned(d.owned);
  p.podium = readPodium(d.podium);
  // The colour last chosen, if this player may wear it (else the body's first colour).
  const look = checkLoadout(d);
  if (look)
    Object.assign(p, { body: look.body, palette: canWear(p, look.body, look.palette) ? look.palette : 0 });
  const best = (d.best && typeof d.best === 'object' ? d.best : {}) as Record<string, unknown>;
  for (const [id, ticks] of Object.entries(best))
    if (isTrackId(id) && count(ticks) > 0) p.best[id] = ticks as number;
  return p;
}

/** How one race went for this player, to add to the profile. */
export interface RaceOutcome {
  track: string;
  /** The body it ran with (the medal colours count places per body). */
  body: BodyId;
  /** 1 = first. */
  place: number;
  players: number;
  /** Ticks from the start to the finish line, or -1 if the player did not finish. */
  time: number;
  coins: number;
}

/**
 * Adds a race to the profile. Wins count only against someone (a race with at least two runners),
 * and so does the best time, like the coins.
 */
export function addRace(p: Profile, r: RaceOutcome): Profile {
  const raced = r.players >= 2;
  const best = { ...p.best };
  if (raced && r.time > 0 && (!best[r.track] || r.time < best[r.track]!)) best[r.track] = r.time;
  // The best place at the finish with this body on this circuit (medal colours).
  let podium = p.podium;
  const was = p.podium[r.body]?.[r.track];
  if (raced && r.time > 0 && r.place >= 1 && (was === undefined || r.place < was))
    podium = { ...p.podium, [r.body]: { ...(p.podium[r.body] ?? {}), [r.track]: r.place } };
  return {
    ...p,
    races: p.races + (raced ? 1 : 0),
    wins: p.wins + (raced && r.place === 1 ? 1 : 0),
    coins: p.coins + r.coins,
    best,
    podium,
  };
}

/**
 * Adds a guest's profile (kept on its device) to the cloud one, when the guest adds an email: counts
 * add up, each circuit keeps its best time and each body its best places, colours bought are kept
 * from both, and the runner is the guest's last choice.
 */
export function merge(cloud: Profile, guest: Profile): Profile {
  const best = { ...cloud.best };
  for (const [id, ticks] of Object.entries(guest.best)) if (!best[id] || ticks < best[id]!) best[id] = ticks;
  const podium: Profile['podium'] = {};
  for (const body of BODY_IDS)
    for (const src of [cloud.podium[body], guest.podium[body]])
      for (const [id, place] of Object.entries(src ?? {}))
        if ((podium[body]?.[id] ?? Infinity) > place) (podium[body] ??= {})[id] = place;
  return {
    body: guest.body,
    palette: guest.palette,
    races: cloud.races + guest.races,
    wins: cloud.wins + guest.wins,
    coins: cloud.coins + guest.coins,
    best,
    owned: [...new Set([...cloud.owned, ...guest.owned])],
    podium,
  };
}
