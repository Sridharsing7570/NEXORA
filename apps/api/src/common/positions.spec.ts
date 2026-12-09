import { keyAfter, sequentialKeys } from './positions';

/** Byte-wise comparison, like the database's C.UTF-8 collation. */
const byteOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('order keys', () => {
  it('starts at a0 and follows the fractional-indexing integer format', () => {
    expect(sequentialKeys(3)).toEqual(['a0', 'a1', 'a2']);
    const keys = sequentialKeys(64);
    expect(keys[61]).toBe('az');
    expect(keys[62]).toBe('b00');
    expect(keys[63]).toBe('b01');
  });

  it('produces keys that sort in generation order', () => {
    const keys = sequentialKeys(5000);
    expect([...keys].sort(byteOrder)).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('places a key after the last one, including keys with a fractional part', () => {
    expect(keyAfter(null)).toBe('a0');
    expect(keyAfter('a5')).toBe('a6');
    expect(keyAfter('az')).toBe('b00');
    // "a5V" sits between a5 and a6 (made by a client inserting between them).
    expect(keyAfter('a5V')).toBe('a6');
    expect(byteOrder(keyAfter('a5V'), 'a5V')).toBe(1);
  });

  it('rejects keys it does not understand', () => {
    expect(() => keyAfter('Zz')).toThrow();
  });
});
