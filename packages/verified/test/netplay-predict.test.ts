// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Netplay } from '@mesh2play/verified';

type In = { dx: number };

/** Two screens, 10 frames of delay each way. Player b walks right for 30 frames and stops. */
function walkAndStop(predict?: (player: string, last: In, ahead: number) => In) {
  let frame = 0;
  const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
  const handlers = new Map<string, (from: string, msg: unknown) => void>();
  const links = (me: string, other: string) => ({
    broadcast: (msg: unknown) => (queue.push({ at: frame + 10, to: other, from: me, msg: structuredClone(msg) }), 1),
    onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
  });
  const sim = () => {
    let st = { b: 0 };
    return {
      get b() { return st.b; },
      snapshot: () => ({ ...st }),
      restore: (s: unknown) => { st = { ...(s as typeof st) }; },
      step: (inp: Readonly<Record<string, In>>) => { st = { b: st.b + inp.b!.dx }; },
    };
  };
  const sa = sim(), sb = sim();
  const opts = { players: ['a', 'b'], emptyInput: { dx: 0 }, ...(predict ? { predict } : {}) };
  const pa = new Netplay<In>({ links: links('a', 'b'), me: 'a', sim: sa, ...opts });
  const pb = new Netplay<In>({ links: links('b', 'a'), me: 'b', sim: sb, ...opts });
  let furthestOnA = 0; // where screen a ever drew player b
  let furthestSettledOnA = 0; // the same, drawing b from the settled state (only real inputs)
  for (frame = 0; frame < 120; frame++) {
    for (const m of queue.filter((q) => q.at <= frame)) handlers.get(m.to)?.(m.from, m.msg);
    queue.splice(0, queue.length, ...queue.filter((q) => q.at > frame));
    pa.tick({ dx: 0 });
    pb.tick({ dx: frame < 30 ? 1 : 0 });
    furthestOnA = Math.max(furthestOnA, sa.b);
    const t = Math.min(pa.session.confirmedTick + 1, pa.session.tick - 1);
    const settled = pa.session.settledState(t) as { b: number } | undefined;
    if (settled) furthestSettledOnA = Math.max(furthestSettledOnA, settled.b);
  }
  return { finalA: sa.b, finalB: sb.b, furthestOnA, furthestSettledOnA };
}

describe('Netplay predict', () => {
  it('by default the other player is predicted to keep going: it runs past the stop, then is corrected', () => {
    const r = walkAndStop();
    expect(r.finalA).toBe(r.finalB);
    expect(r.furthestOnA).toBeGreaterThan(r.finalA);
  });

  it('repeating the last input for a few ticks, then assuming a stop, overshoots by those ticks at most', () => {
    const r = walkAndStop((_p, last, ahead) => (ahead <= 3 ? last : { dx: 0 }));
    expect(r.finalA).toBe(r.finalB);
    expect(r.furthestOnA).toBeGreaterThan(r.finalA); // it did guess on…
    expect(r.furthestOnA - r.finalA).toBeLessThanOrEqual(3); // …but only 3 ticks of movement
  });

  it('drawing the other player from the settled state never shows it past where it really was', () => {
    const r = walkAndStop();
    expect(r.furthestOnA).toBeGreaterThan(r.finalA); // the predicted state overshoots…
    expect(r.furthestSettledOnA).toBe(r.finalB); // …the settled one never does, and catches up
  });

  it('predicting "they stopped" never draws the player past where it really stopped', () => {
    const r = walkAndStop(() => ({ dx: 0 }));
    expect(r.finalA).toBe(r.finalB);
    expect(r.furthestOnA).toBe(r.finalA);
  });
});
