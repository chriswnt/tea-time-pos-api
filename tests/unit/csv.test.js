import { describe, expect, it } from 'vitest';
import { escapeCsvCell, rowsToCsv } from '../../src/utils/csv.js';

describe('CSV sanitisation', () => {
  it('prefixes formula-like text with an apostrophe', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+123')).toBe("'+123");
    expect(escapeCsvCell('-cmd')).toBe("'-cmd");
    expect(escapeCsvCell('@import')).toBe("'@import");
  });

  it('does not alter numeric values', () => {
    expect(escapeCsvCell(-15000)).toBe('-15000');
    expect(escapeCsvCell(15000)).toBe('15000');
  });

  it('quotes commas, quotes and newlines', () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('a"b')).toBe('"a""b"');
    expect(escapeCsvCell('a\nb')).toBe('"a\nb"');
  });

  it('builds CSV rows', () => {
    expect(rowsToCsv([['a', 1], ['b', '=x']])).toBe('a,1\r\nb,\'=x');
  });
});
