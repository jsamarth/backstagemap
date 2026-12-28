// The short addresses people share, such as backstagemap.com/s/k3j9x2ab. The code is the first 40 bits
// of the show's id in letters and digits, so nothing about it has to be stored.

const HEX_DIGITS = 10;
const CODE_LENGTH = 8;

/** Tells Google Analytics that a visit came from a shared link. The page it opens says which show. */
export const SHARE_TAGS = "utm_source=share&utm_medium=link";

export function shareCode(id: string): string {
  return parseInt(id.replace(/-/g, "").slice(0, HEX_DIGITS), 16).toString(36).padStart(CODE_LENGTH, "0");
}

/** The first and last id a code can stand for, or null when it isn't a code. */
export function idsForCode(code: string): { from: string; to: string } | null {
  if (!/^[0-9a-z]{8}$/i.test(code)) return null;
  const start = parseInt(code, 36).toString(16).padStart(HEX_DIGITS, "0");
  if (start.length > HEX_DIGITS) return null;
  const id = (fill: string) => start.padEnd(32, fill).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  return { from: id("0"), to: id("f") };
}
