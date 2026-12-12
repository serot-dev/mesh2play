// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { stageLayout } from '../src/app/layout';

describe('the stage on any screen', () => {
  const ratio = (r: { w: number; h: number }) => r.w / r.h;

  it('in a race the picture is always whole, 16:9, and inside the screen', () => {
    for (const [W, H] of [
      [390, 844],
      [844, 390],
      [820, 1180],
      [1180, 820],
      [1366, 768],
      [1920, 1080],
      [2560, 1080],
      [320, 480],
    ] as const)
      for (const touch of [false, true]) {
        const r = stageLayout(W, H, false, touch);
        expect(ratio(r)).toBeCloseTo(16 / 9, 5);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(W + 1e-6);
        expect(r.y + r.h).toBeLessThanOrEqual(H + 1e-6);
        if (!touch) expect(r.touch).toBe('none');
      }
  });

  it('the touch buttons go where they hide nothing: under the picture upright, beside it sideways', () => {
    const upright = stageLayout(390, 844, false, true);
    expect(upright.touch).toBe('below');
    expect(upright.w).toBe(390);
    expect(844 - (upright.y + upright.h)).toBeGreaterThanOrEqual(150);
    const sideways = stageLayout(844, 390, false, true);
    expect(sideways.touch).toBe('sides');
    expect(sideways.x).toBeGreaterThanOrEqual(142);
    expect(stageLayout(1180, 820, false, true).touch).toBe('below'); // a tablet: room underneath
    expect(stageLayout(1920, 1080, false, false).touch).toBe('none');
  });

  it('a small picture draws a bigger HUD; a big one draws it as designed', () => {
    expect(stageLayout(390, 844, false, true).hud).toBeGreaterThan(1);
    expect(stageLayout(390, 844, false, true).hud).toBeLessThanOrEqual(1.3);
    expect(stageLayout(1920, 1080, false, false).hud).toBe(1);
  });

  it('behind menus the picture covers the whole screen', () => {
    for (const [W, H] of [
      [390, 844],
      [2560, 1080],
    ] as const) {
      const r = stageLayout(W, H, true, true);
      expect(r.touch).toBe('none');
      expect(r.x).toBeLessThanOrEqual(0);
      expect(r.y).toBeLessThanOrEqual(0);
      expect(r.x + r.w).toBeGreaterThanOrEqual(W - 1e-6);
      expect(r.y + r.h).toBeGreaterThanOrEqual(H - 1e-6);
    }
  });
});
