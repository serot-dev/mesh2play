// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { formatMoney, parseMoney, splitMoney, type MoneyFormat } from '../src';

const coins: MoneyFormat = { units: [{ size: 10_000, short: 'g', name: 'gold' }, { size: 100, short: 's', name: 'silver' }, { size: 1, short: 'b', name: 'bronze' }] };
const gc: MoneyFormat = { decimals: 2, symbol: 'GC', symbolAfter: true, thousands: ',' };

describe('money', () => {
  it('denominations', () => {
    expect(formatMoney(1_234_567, coins)).toBe('123g 45s 67b');
    expect(formatMoney(10_005, coins)).toBe('1g 5b');
    expect(formatMoney(10_005, { ...coins, showZero: true })).toBe('1g 0s 5b');
    expect(formatMoney(0, coins)).toBe('0b');
    expect(splitMoney(250, coins.units!)).toEqual([{ short: 'g', name: 'gold', n: 0 }, { short: 's', name: 'silver', n: 2 }, { short: 'b', name: 'bronze', n: 50 }]);
    expect(parseMoney('2g 5s', coins)).toBe(20_500);
    expect(parseMoney('3 gold 1b', coins)).toBe(30_001);
    expect(parseMoney('2x', coins)).toBeNull();
    expect(parseMoney('', coins)).toBeNull();
  });
  it('decimals, symbols, separators', () => {
    expect(formatMoney(123456, gc)).toBe('1,234.56 GC');
    expect(formatMoney(5, gc)).toBe('0.05 GC');
    expect(formatMoney(-150, { decimals: 2, symbol: '€', decimal: ',' })).toBe('-€1,50');
    expect(parseMoney('1,234.56 GC', gc)).toBe(123456);
    expect(parseMoney('12.5', gc)).toBe(1250);
    expect(parseMoney('12.555', gc)).toBeNull();
    expect(formatMoney(1500, {})).toBe('1500');
  });
});

describe('formatMoney edges', () => {
  it('never prints "-0", and refuses NaN instead of printing it', () => {
    expect(formatMoney(-0.5, { decimals: 2 })).toBe('0.00');
    expect(formatMoney(-150, { decimals: 2 })).toBe('-1.50');
    expect(() => formatMoney(Number.NaN)).toThrow(RangeError);
  });
});
