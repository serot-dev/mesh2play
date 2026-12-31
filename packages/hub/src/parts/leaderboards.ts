// Mesh2Play — developed by Serot.Dev — MIT License
/** Leaderboards: a final `score` receipt puts its player on one. */
import type { Receipt } from '@mesh2play/proof';
import { enc } from '../text';
import type { Hub } from './hub';
import type { State } from './state';

export type LeaderboardsHelpers = ReturnType<typeof leaderboardsHelpers>;
export function leaderboardsHelpers({ o, boards, boardTop, economy, listed }: State) {
  /** A `score` receipt, on its leaderboard: its player's, whichever of its devices it played on. */
  function scoreOf(id: string, player: string, { kind, data }: Receipt) {
    // Board names up to 64 bytes, as in the PHP hub (a longer one was kept here and dropped there).
    if (kind === 'score' && typeof data.board === 'string' && enc.encode(data.board).length <= 64 && Number.isSafeInteger(data.score)) {
      const b = boards.get(data.board) ?? new Map<string, number>();
      const score = data.score as number, was = b.get(player) ?? null, next = scored(data.board, was, score);
      if (next !== null) b.set(player, next);
      boards.set(data.board, b);
      boardTop.delete(data.board);
      economy.note(id, player, { board: { name: data.board, player, score, was } });
    }
  }
  /** What a leaderboard shows for a player that had `was` (null: nothing) after one more score. */
  const scored = (board: string, was: number | null, s: number): number | null => {
    if (!summed(board)) return ascending(board) ? Math.min(was ?? Infinity, s) : Math.max(was ?? -Infinity, s);
    return s >= 1 && s <= 1e12 && (was ?? 0) + s <= Number.MAX_SAFE_INTEGER ? (was ?? 0) + s : was;
  };

  /** A board where the lowest score wins (`lowerIsBetter`). */
  const ascending = (board: string) => listed(o.lowerIsBetter, board);
  /** A board that adds up (`sumBoards`). */
  const summed = (board: string) => listed(o.sumBoards, board);

  return { scoreOf, scored, ascending };
}

export function leaderboardsRoutes({ route, authed, qInt, boards, ascending, boardTop, myCharacters }: Hub): void {
  route('GET', '/leaderboards/:board', async (req, url, [id]) => {
    const a = await authed(req);
    const limit = Math.min(100, Math.max(1, qInt(url, 'limit', 20)));
    const board = boards.get(id!) ?? new Map<string, number>(), up = ascending(id!);
    const before = (x: { player: string; score: number }, y: { player: string; score: number }) => (up ? x.score < y.score : x.score > y.score) || (x.score === y.score && x.player < y.player);
    let top = boardTop.get(id!);
    if (!top) {
      // The best 100 in one pass (a sorted list of at most 100, binary insertion): no full sort.
      top = [];
      for (const [player, score] of board) {
        const e = { player, score };
        if (top.length === 100 && !before(e, top[99]!)) continue;
        let lo = 0, hi = top.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (before(top[mid]!, e)) lo = mid + 1;
          else hi = mid;
        }
        top.splice(lo, 0, e);
        if (top.length > 100) top.pop();
      }
      if (boards.has(id!)) boardTop.set(id!, top);
    }
    // Where the one that asks is, on the list or not.
    const mine = { player: a.id, score: board.get(a.id) ?? 0 };
    let place = 1;
    if (board.has(a.id)) for (const [player, score] of board) if (before({ player, score }, mine)) place++;
    return {
      entries: top.slice(0, limit).map((e) => ({ ...e, ...(myCharacters(e.player)[0] ? { name: myCharacters(e.player)[0]!.name } : {}) })),
      ...(board.has(a.id) ? { mine: { score: mine.score, place } } : {}),
    };
  });
}
