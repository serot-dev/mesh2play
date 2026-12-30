// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { InterpolationBuffer, IsoProjection, screenDirToIsoDir } from 'mesh2play';
import { keysToDir, vectorToDir } from '../src/screen/directions';
import { createI18n, detectLanguage, translateDom } from 'mesh2play/i18n';

describe('IsoProjection', () => {
  it('screen ↔ tile round trip', () => {
    const iso = new IsoProjection(64, 32);
    for (const [x, y] of [[0, 0], [5, 3], [10, 20], [-2, 7]] as const) {
      const { sx, sy } = iso.toScreen(x, y);
      expect(iso.toTile(sx, sy)).toEqual({ x, y });
    }
    expect(iso.depth(2, 2)).toBeGreaterThan(iso.depth(1, 2));
  });
});

describe('directions', () => {
  it('vector → 8 screen directions', () => {
    expect(vectorToDir(0, -1)).toBe(0);
    expect(vectorToDir(1, 0)).toBe(2);
    expect(vectorToDir(0, 1)).toBe(4);
    expect(vectorToDir(-1, -1)).toBe(7);
    expect(vectorToDir(0.1, 0, 1)).toBe(-1);
  });
  it('up on screen is north-west on the iso map', () => {
    expect(screenDirToIsoDir(0)).toBe(7);
    expect(screenDirToIsoDir(2)).toBe(1);
    expect(screenDirToIsoDir(-1)).toBe(-1);
  });
  it('combined keys', () => {
    expect(keysToDir(['KeyW', 'KeyD'])).toBe(1);
    expect(keysToDir(['KeyW', 'KeyS'])).toBe(-1);
  });
});

describe('InterpolationBuffer', () => {
  it('interpolates with delay', () => {
    const b = new InterpolationBuffer(100);
    b.push(0, 0, 0);
    b.push(100, 10, 0);
    expect(b.sample(150).x).toBeCloseTo(5);
    expect(b.sample(500).x).toBe(10);
    expect(b.sample(50).x).toBe(0);
  });

  it('a late packet: freezes by default, keeps moving for a bounded time with extrapolateMs', () => {
    const still = new InterpolationBuffer(100);
    const going = new InterpolationBuffer(100, { extrapolateMs: 150 });
    for (const b of [still, going]) {
      b.push(0, 0, 0);
      b.push(100, 10, 0); // 0.1 units per ms; the next sample never comes
    }
    expect(still.sample(250).x).toBe(10); // frozen at the last sample
    expect(going.sample(250).x).toBeCloseTo(15); // 50 ms past the last sample: still moving
    expect(going.sample(1000).x).toBeCloseTo(25); // but no more than 150 ms of guessing
    going.push(300, 12, 0); // the real one arrives: back to interpolating, no jump forward
    expect(going.sample(400).x).toBeCloseTo(12);
    expect(new InterpolationBuffer(100, 5).delayMs).toBe(100); // the old (delay, maxSamples) form still works
  });

  it('interpolates height in 3D, and turns by the short way', async () => {
    const { lerpAngle } = await import('../src');
    const b = new InterpolationBuffer(100);
    b.push(0, 0, 0, 100);
    b.push(100, 0, 0, 200);
    expect(b.sample(150)).toEqual({ x: 0, y: 0, z: 150 });
    const deg = (d: number) => (d * Math.PI) / 180;
    expect(lerpAngle(deg(350), deg(10), 0.5)).toBeCloseTo(deg(360)); // through 0°, not 180°
    expect(lerpAngle(deg(10), deg(350), 0.5)).toBeCloseTo(deg(0));
    expect(lerpAngle(deg(0), deg(90), 0.5)).toBeCloseTo(deg(45));
  });
});

describe('i18n', () => {
  it('detects language and falls back', async () => {
    expect(detectLanguage(['es', 'en'], ['es-ES', 'en'])).toBe('es');
    expect(detectLanguage(['es', 'en'], ['fr'])).toBeUndefined();
    const i18n = await createI18n({
      resources: { es: { translation: { hi: 'Hola {{name}}' } }, en: { translation: { hi: 'Hi {{name}}', only: 'Only EN' } } },
      fallback: 'en',
      language: 'es',
    });
    expect(i18n.t('hi', { name: 'Ana' })).toBe('Hola Ana');
    expect(i18n.t('only')).toBe('Only EN');
  });
});

describe('VirtualJoystick', () => {
  it('lets go when the window loses focus mid-drag (no pointerup ever comes)', async () => {
    const on = new Map<string, (e: unknown) => void>();
    const el = () => ({ style: {} as Record<string, string>, className: '', appendChild() {}, remove() {}, setAttribute() {} });
    const g = globalThis as unknown as Record<string, unknown>;
    const saved = { window: g.window, document: g.document };
    g.window = { addEventListener: (t: string, fn: (e: unknown) => void) => on.set(t, fn), removeEventListener: (t: string) => on.delete(t) };
    g.document = { createElement: el };
    try {
      const { VirtualJoystick } = await import('../src/screen/input');
      const zoneOn = new Map<string, (e: unknown) => void>();
      const zone = { ...el(), getBoundingClientRect: () => ({ left: 0, top: 0 }), addEventListener: (t: string, fn: (e: unknown) => void) => zoneOn.set(t, fn), removeEventListener() {} };
      const j = new VirtualJoystick(zone as never);
      const seen: number[] = [];
      j.onChange((s) => seen.push(s.dir));
      zoneOn.get('pointerdown')!({ pointerId: 1, clientX: 100, clientY: 100, preventDefault() {} });
      on.get('pointermove')!({ pointerId: 1, clientX: 160, clientY: 100 });
      expect(j.state.dir).not.toBe(-1);
      on.get('blur')!({});
      expect(j.state.dir).toBe(-1); // stopped
      j.destroy();
      expect(on.has('blur')).toBe(false);
    } finally {
      g.window = saved.window;
      g.document = saved.document;
    }
  });
});

describe('createI18n page language', () => {
  it('sets <html lang> from the start, not only after a change', async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const saved = g.document;
    const html = { lang: '' };
    g.document = { documentElement: html };
    try {
      await createI18n({ resources: { es: { translation: { hi: 'hola' } } }, language: 'es' });
      expect(html.lang).toBe('es');
    } finally {
      g.document = saved;
    }
  });

  it('lays an Arabic or Hebrew page out right to left, and back', async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const saved = g.document;
    const html = { lang: '', dir: '' };
    g.document = { documentElement: html };
    try {
      const i18n = await createI18n({ resources: { ar: { translation: { hi: 'مرحبا' } }, en: { translation: { hi: 'hi' } } }, language: 'ar' });
      expect(html).toEqual({ lang: 'ar', dir: 'rtl' });
      await i18n.changeLanguage('en');
      expect(html).toEqual({ lang: 'en', dir: 'ltr' });
      await i18n.changeLanguage('he');
      expect(html.dir).toBe('rtl');
    } finally {
      g.document = saved;
    }
  });

  it('translates aria-label, title and alt too (what a screen reader says)', async () => {
    const i18n = await createI18n({ resources: { es: { translation: { close: 'Cerrar', map: 'Mapa', logo: 'Logotipo', name: 'Nombre' } } }, language: 'es' });
    const els = [
      { dataset: { i18nAriaLabel: 'close' } as Record<string, string>, attrs: {} as Record<string, string>, sel: '[data-i18n-aria-label]' },
      { dataset: { i18nTitle: 'map' } as Record<string, string>, attrs: {} as Record<string, string>, sel: '[data-i18n-title]' },
      { dataset: { i18nAlt: 'logo' } as Record<string, string>, attrs: {} as Record<string, string>, sel: '[data-i18n-alt]' },
      { dataset: { i18nPlaceholder: 'name' } as Record<string, string>, attrs: {} as Record<string, string>, sel: '[data-i18n-placeholder]' },
    ].map((e) => ({ ...e, setAttribute(k: string, v: string) { e.attrs[k] = v; } }));
    const root = { querySelectorAll: (sel: string) => els.filter((e) => e.sel === sel) } as unknown as ParentNode;
    translateDom(i18n, root);
    expect(els.map((e) => e.attrs)).toEqual([{ 'aria-label': 'Cerrar' }, { title: 'Mapa' }, { alt: 'Logotipo' }, { placeholder: 'Nombre' }]);
  });
});
