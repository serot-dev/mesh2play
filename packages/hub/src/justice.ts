// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Reports, verdicts and appeals. What anybody says of a player (a committee that replaced its
 * leader, another player in the game's menu) is a hint: it is kept for the staff and changes
 * nothing by itself. Only a verdict does (reputation, a ban, what it won undone), the player reads
 * why, may appeal it once, and gets everything back if it was wrong. The PHP hub (`Justice.php`)
 * has the same rules, checked by the conformance suite.
 */
import { sha256 } from '@mesh2play/trust';
import type { AppealAnswer, BanList, ReportKind, ReportsAbout, Verdict, VerdictKind } from './types';

/** Limits shared with the PHP hub. */
export const JUSTICE_RULES = {
  /** Reports a player can have open, about others; the oldest goes first. */
  perReporter: 50,
  /** Reports kept in all, open; the oldest goes first (those of accounts with standing last). */
  total: 20_000,
  /** Reports kept about one account, open; the oldest goes first (those of accounts with standing last). */
  perAccount: 200,
  /** Characters of what a report says, and of a verdict's reason. */
  detail: 500,
  /** Characters of an appeal, and of its answer. */
  text: 1000,
  /** Reputation a verdict for cheating takes from each of the account's keys. */
  points: 1000,
  /** Verdicts kept for each account (the newest). */
  verdicts: 50,
  /** Banned keys in the signed list (`GET /v1/bans`), the newest bans first: 40 KB at most, as players pass it on. */
  bans: 1000,
  /** The signed list is made again this often at most. */
  bansMs: 60_000,
  /** An appeal signed with a device key is valid this long. */
  signedMs: 300_000,
} as const;

export interface Report {
  by: string;
  account: string;
  kind: Exclude<ReportKind, 'agree'>;
  detail: string;
  at: number;
  /** Its reporter had standing then. */
  standing: boolean;
}

/** A verdict as it is stored: what it took from each key (`points`) and the receipts it undid, the newest first, to give back if it is overturned. */
export type StoredVerdict = Omit<Verdict, 'undone'> & { points: [string, number][]; undone: string[] };

export class Justice {
  /** `reporter|account|kind` → the report: saying it again replaces it. */
  readonly reports = new Map<string, Report>();
  readonly verdicts = new Map<string, StoredVerdict>();

  report(r: Report): void {
    const k = `${r.by}|${r.account}|${r.kind}`;
    this.reports.delete(k);
    this.reports.set(k, r);
    // Too many: the oldest goes, those of accounts with standing last (the others are easy to make by the thousand).
    const trim = (max: number, mine: (x: Report) => boolean) => {
      let n = 0, first: string | undefined, weak: string | undefined;
      for (const [key, x] of this.reports) {
        if (!mine(x)) continue;
        n++;
        first ??= key;
        if (!x.standing) weak ??= key;
      }
      if (n > max) this.reports.delete((weak ?? first)!);
    };
    trim(JUSTICE_RULES.perReporter, (x) => x.by === r.by);
    trim(JUSTICE_RULES.perAccount, (x) => x.account === r.account);
    if (this.reports.size > JUSTICE_RULES.total) trim(JUSTICE_RULES.total, () => true);
  }

  /** What is said of each account and nobody has judged yet: those with most reports by accounts with standing first. */
  open(limit = 100): ReportsAbout[] {
    return this.gathered(() => true).slice(0, limit);
  }

  /** What is said of one account, still open. */
  about(account: string): ReportsAbout | null {
    return this.gathered((r) => r.account === account)[0] ?? null;
  }

  private gathered(which: (r: Report) => boolean): ReportsAbout[] {
    const by = new Map<string, Report[]>();
    for (const r of this.reports.values()) {
      if (!which(r)) continue;
      const l = by.get(r.account);
      if (l) l.push(r);
      else by.set(r.account, [r]);
    }
    const out = [...by].map(([account, all]): ReportsAbout => {
      all.sort((a, b) => b.at - a.at || (a.by < b.by ? -1 : 1));
      const kinds: Record<string, number> = {};
      for (const r of all) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
      return {
        account, total: all.length, standing: all.filter((r) => r.standing).length, kinds, at: all[0]!.at,
        latest: all.slice(0, 5).map(({ by: from, kind, detail, at, standing }) => ({ by: from, kind, detail, at, standing })),
        verdicts: 0,
      };
    });
    const of = new Map(out.map((x) => [x.account, x]));
    for (const v of this.verdicts.values()) if (v.status === 'stands' && of.has(v.account)) of.get(v.account)!.verdicts++;
    return out.sort((a, b) => b.standing - a.standing || b.total - a.total || b.at - a.at || (a.account < b.account ? -1 : 1));
  }

  /** What an account says of others, still open, the oldest first (its data export). */
  by(account: string): Omit<Report, 'by' | 'standing'>[] {
    return [...this.reports.values()].filter((r) => r.by === account).map(({ account: about, kind, detail, at }) => ({ account: about, kind, detail, at }));
  }

  /** The reports about an account were judged: they go. How many there were. */
  close(account: string): number {
    let n = 0;
    for (const [k, r] of this.reports) if (r.account === account && this.reports.delete(k)) n++;
    return n;
  }

  judge(v: StoredVerdict): void {
    this.verdicts.set(v.id, v);
    const mine = [...this.verdicts.values()].filter((x) => x.account === v.account).sort((a, b) => a.at - b.at);
    for (const old of mine.slice(0, Math.max(0, mine.length - JUSTICE_RULES.verdicts))) this.verdicts.delete(old.id);
  }

  /** The verdicts, the newest first: of one account, or those with an appeal nobody answered. */
  list(o: { account?: string; appealed?: boolean }, limit = 100): StoredVerdict[] {
    return [...this.verdicts.values()]
      .filter((v) => (o.account === undefined || v.account === o.account) && (!o.appealed || (v.appeal && !v.answer)))
      .sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))
      .slice(0, limit);
  }

  erase(account: string): void {
    for (const [k, r] of this.reports) if (r.by === account || r.account === account) this.reports.delete(k);
    for (const [k, v] of this.verdicts) if (v.account === account) this.verdicts.delete(k);
  }
}

/** A verdict as the staff sees it. */
export const verdictView = ({ points, undone, ...v }: StoredVerdict): Verdict => (void points, { ...v, undone: undone.length });
/** A verdict as the player it is about sees it: not who decided. */
export const ownVerdict = (v: StoredVerdict): Omit<Verdict, 'by'> & { by: '' } => ({ ...verdictView(v), by: '', ...(v.answer ? { answer: { ...v.answer, by: '' } as AppealAnswer } : {}) });
/** What `kind` a verdict may be. */
export const VERDICT_KINDS: readonly VerdictKind[] = ['cheating', 'abuse', 'name', 'other'];

/** How a device key is written in the signed list of who may not play (`GET /v1/bans`). */
export const banMark = (key: string): string => sha256(`m2p.ban|${key}`).slice(0, 32);
/** Whether a key is on a list the hub signed (`verifyBans`), at `now` (the hub's time). */
export function bannedBy(list: BanList, key: string, now: number): boolean {
  const mark = banMark(key);
  return list.bans.some(([m, until]) => m === mark && (until === 0 || until > now));
}
