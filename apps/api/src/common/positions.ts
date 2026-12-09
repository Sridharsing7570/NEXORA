/**
 * Order keys for `position` columns, in the fractional-indexing format ("a0", "a1", … "az",
 * "b00", …) so clients using that library can later insert between any two keys. Only the
 * integer part is generated here: the head letter gives the digit count ('a' → 1, 'b' → 2, …)
 * and the digits are base 62. Keys sort correctly byte-wise, which the database's C.UTF-8
 * collation does.
 */

const DIGITS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const FIRST_KEY = 'a0';

function integerLength(head: string): number {
  if (head < 'a' || head > 'z') {
    throw new Error(`Unsupported order key head: ${head}`);
  }
  return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2;
}

/** The next integer key: "a0" → "a1", "az" → "b00". */
function incrementInteger(key: string): string {
  const head = key[0]!;
  const digits = key.slice(1).split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    const next = DIGITS.indexOf(digits[i]!) + 1;
    if (next < DIGITS.length) {
      digits[i] = DIGITS[next]!;
      return head + digits.join('');
    }
    digits[i] = '0';
  }
  // Every digit overflowed: move to the next head, which has one more digit.
  if (head === 'z') {
    throw new Error('Order key space exhausted');
  }
  return String.fromCharCode(head.charCodeAt(0) + 1) + '0'.repeat(digits.length + 1);
}

/** A key that sorts after `key` (or the first key when there is none). */
export function keyAfter(key: string | null | undefined): string {
  if (!key) return FIRST_KEY;
  const integer = key.slice(0, integerLength(key[0]!));
  return incrementInteger(integer);
}

/** `count` ascending keys starting at the first key; the same count always gives the same keys. */
export function sequentialKeys(count: number): string[] {
  const keys: string[] = [];
  let key = FIRST_KEY;
  for (let i = 0; i < count; i++) {
    keys.push(key);
    key = incrementInteger(key);
  }
  return keys;
}
