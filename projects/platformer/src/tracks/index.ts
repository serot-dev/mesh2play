// Mesh2Play — developed by Serot.Dev — MIT License
// The circuits of the game, in the order they are offered.
import type { TrackData } from '../rules/track';
import { ATHLETICS } from './athletics';
import { CASTLE } from './castle';
import { CAVES } from './caves';
import { JUNGLE } from './jungle';
import { MOUNTAIN } from './mountain';

export const TRACKS: readonly TrackData[] = [ATHLETICS, CASTLE, JUNGLE, MOUNTAIN, CAVES];

/** A circuit by id (null if there is none: a message from another player is checked with this). */
export const trackById = (id: string): TrackData | null => TRACKS.find((t) => t.id === id) ?? null;
