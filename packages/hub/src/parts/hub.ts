// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The parts of the hub, put together: what it keeps (`state.ts`), what each part offers the others
 * (`…Helpers`, each made with those before it) and its routes (`…Routes`). The PHP hub has the same
 * parts, by the same names, in `hub-php/src/Parts`.
 */
import type { HubOptions } from '../options';
import { accountsHelpers, accountsRoutes } from './accounts';
import { charactersHelpers, charactersRoutes } from './characters';
import { economyRoutes } from './economy';
import { edgesHelpers, edgesRoutes } from './edges';
import { friendsHelpers, friendsRoutes } from './friends';
import { guildsRoutes } from './guilds';
import { iceRoutes } from './ice';
import { judgingHelpers, judgingRoutes } from './judging';
import { justiceHelpers, justiceRoutes } from './justice';
import { leaderboardsHelpers, leaderboardsRoutes } from './leaderboards';
import { limitsHelpers } from './limits';
import { matchmakingHelpers, matchmakingRoutes } from './matchmaking';
import { messagesHelpers, messagesRoutes } from './messages';
import { offlineHelpers, offlineRoutes } from './offline';
import { partiesHelpers, partiesRoutes } from './parties';
import { privacyHelpers, privacyRoutes } from './privacy';
import { publicationsRoutes } from './publications';
import { receiptsHelpers, receiptsRoutes } from './receipts';
import { requestsHelpers } from './requests';
import { roomsRoutes } from './rooms';
import { sessionsHelpers } from './sessions';
import { sharedHelpers, sharedRoutes } from './shared';
import { signallingHelpers, signallingRoutes } from './signalling';
import { staffHelpers, staffRoutes } from './staff';
import { createState } from './state';
import { statusHelpers, statusRoutes } from './status';
import { storeRoutes } from './store';
import { undoHelpers, undoRoutes } from './undo';

/** All that the parts share. */
export type Hub = ReturnType<typeof hubParts>;
export function hubParts(o: HubOptions) {
  const state = createState(o);
  const own = {
    ...state,
    ...friendsHelpers(state),
    ...signallingHelpers(state),
    ...messagesHelpers(state),
    ...statusHelpers(state),
    ...judgingHelpers(state),
    ...receiptsHelpers(state),
    ...leaderboardsHelpers(state),
    ...offlineHelpers(state),
    ...requestsHelpers(),
    ...charactersHelpers(state),
    ...matchmakingHelpers(state),
    ...sharedHelpers(state),
  };
  // Those that need others: erasing an account leaves its party, a session of an expired guest erases it…
  const group = { ...own, ...partiesHelpers(own) };
  const people = { ...group, ...privacyHelpers(group) };
  const signedIn = { ...people, ...sessionsHelpers(people) };
  const guarded = { ...signedIn, ...limitsHelpers(signedIn), ...accountsHelpers(signedIn), ...edgesHelpers(signedIn), ...staffHelpers(signedIn) };
  return { ...guarded, ...undoHelpers(guarded), ...justiceHelpers(guarded) };
}

/** Every built-in route. */
export function addRoutes(hub: Hub): void {
  statusRoutes(hub);
  accountsRoutes(hub);
  privacyRoutes(hub);
  signallingRoutes(hub);
  edgesRoutes(hub);
  iceRoutes(hub);
  roomsRoutes(hub);
  charactersRoutes(hub);
  receiptsRoutes(hub);
  judgingRoutes(hub);
  undoRoutes(hub);
  economyRoutes(hub);
  storeRoutes(hub);
  justiceRoutes(hub);
  publicationsRoutes(hub);
  offlineRoutes(hub);
  leaderboardsRoutes(hub);
  friendsRoutes(hub);
  matchmakingRoutes(hub);
  sharedRoutes(hub);
  partiesRoutes(hub);
  messagesRoutes(hub);
  guildsRoutes(hub);
  staffRoutes(hub);
}
