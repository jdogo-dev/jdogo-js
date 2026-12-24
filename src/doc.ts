
import { DecodeError, LimitError } from "./errors";
import { scalarText } from "./legible";
/**
 * JDogo 2.0 Document Codec for TypeScript / JavaScript.
 *
 * Lossless, order-preserving encoding of generic JSON-like trees
 * (objects, arrays, strings, numbers, booleans, null).
 * Matches com.jdogo.core.doc.DocCodec in Java byte-for-byte.
 */

const ABSENT = Symbol("ABSENT");

const ANY = 0;
const OBJ = 1;
const ARR = 2;
const CONST = 3;
const DICT = 4;
const PREFIX = 5;
const DELTA = 6;
const TIME = 7; // spec 2.2: '+t' / '+t3', UTC timestamps stored as differences

interface Field {
  name: string;
  kind: number;
  sub?: Field[];
  wrapped?: boolean;
  constVal?: unknown;
  dict?: string[];
  dictIndex?: Map<string, number>;
  prefix?: string;
  suffix?: string;
  delta?: boolean;
  timeUnit?: number; // TIME: 0 = whole seconds ('+t'), 3 = milliseconds ('+t3')
  prev?: bigint | number;
  prevVal?: unknown;
  timeDay?: number; // TIME, while decoding: the day of the last value and its 'YYYY-MM-DDT' text
  timeDayText?: string;
  // Copy sizes (spec 2.3.2 rule 8.1): the text as written of the constant, each dictionary entry, the prefix
  // plus suffix, and the cell that a '^' repeats.
  constSize?: number;
  dictSizes?: number[];
  affixSize?: number;
  prevSize?: number;
}

interface Opts {
  nest: boolean;
  opt: boolean;
  timeDeltas?: boolean;
  sawNested?: boolean;
}

/** Options for {@link encode}. */
export interface EncodeOptions {
  /**
   * Spec 2.2: write columns of canonical UTC timestamps ('2026-11-01T08:05:51Z', or with exactly three
   * fraction digits) as '+t' / '+t3' differences. Readers that only know spec 2.1 reject such documents,
   * so turn it on once every reader is on 2.2. Default false.
   */
  timeDeltas?: boolean;
}

// ------------------------------------------------------------------ timestamps (spec 2.2, '+t' and '+t3')
// Integer calendar arithmetic (proleptic Gregorian, UTC), identical in every SDK, so a timestamp always
// comes back as the exact same string. Date is not used: it accepts and normalizes too much.

const TS_RE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{3}))?Z$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function daysFromCivil(y: number, m: number, d: number): number {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z: number): [number, number, number] {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, d];
}

const TIME_MIN_SECONDS = daysFromCivil(1, 1, 1) * 86400;
const TIME_MAX_SECONDS = daysFromCivil(9999, 12, 31) * 86400 + 86399;

/**
 * [unit, value] for a canonical UTC timestamp: 'YYYY-MM-DDTHH:MM:SSZ' gives [0, seconds since 1970],
 * 'YYYY-MM-DDTHH:MM:SS.sssZ' gives [3, milliseconds since 1970]. null for anything else, including dates
 * that do not exist, leap seconds and years before 0001.
 */
export function parseTimestamp(s: string): [number, number] | null {
  const m = TS_RE.exec(s);
  if (m === null) return null;
  const [y, mo, d, h, mi, sec] = [1, 2, 3, 4, 5, 6].map((i) => Number(m[i]));
  if (y < 1 || mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return null;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const dim = mo === 2 && leap ? 29 : DAYS_IN_MONTH[mo - 1];
  if (d < 1 || d > dim) return null;
  const seconds = daysFromCivil(y, mo, d) * 86400 + h * 3600 + mi * 60 + sec;
  return m[7] === undefined ? [0, seconds] : [3, seconds * 1000 + Number(m[7])];
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** The canonical string for a '+t' (unit 0) or '+t3' (unit 3) value, or null outside the years 0001-9999. */
export function formatTimestamp(unit: number, value: number): string | null {
  const seconds = unit === 0 ? value : Math.floor(value / 1000);
  const millis = unit === 0 ? 0 : value - seconds * 1000;
  if (!(seconds >= TIME_MIN_SECONDS && seconds <= TIME_MAX_SECONDS)) return null;
  const days = Math.floor(seconds / 86400);
  const rem = seconds - days * 86400;
  const [y, mo, d] = civilFromDays(days);
  const out = `${pad(y, 4)}-${pad(mo, 2)}-${pad(d, 2)}T${pad(Math.floor(rem / 3600), 2)}:${pad(Math.floor(rem / 60) % 60, 2)}:${pad(rem % 60, 2)}`;
  return out + (unit === 3 ? `.${pad(millis, 3)}Z` : "Z");
}

const TWO_DIGITS: string[] = Array.from({ length: 100 }, (_, i) => (i < 10 ? "0" : "") + i);
const THREE_DIGITS: string[] = Array.from({ length: 1000 }, (_, i) => String(i).padStart(3, "0"));

/**
 * formatTimestamp for a decoding column: the same text, but the 'YYYY-MM-DDT' part is kept on the field and
 * reused while the day stays the same, which is the usual case for consecutive rows.
 */
function formatTimeCached(f: Field, value: number): string | null {
  const unit = f.timeUnit ?? 0;
  const seconds = unit === 0 ? value : Math.floor(value / 1000);
  if (!(seconds >= TIME_MIN_SECONDS && seconds <= TIME_MAX_SECONDS)) return null;
  const days = Math.floor(seconds / 86400);
  if (f.timeDay !== days || f.timeDayText === undefined) {
    const [y, mo, d] = civilFromDays(days);
    f.timeDay = days;
    f.timeDayText = `${pad(y, 4)}-${TWO_DIGITS[mo]}-${TWO_DIGITS[d]}T`;
  }
  const rem = seconds - days * 86400;
  const hms = f.timeDayText + TWO_DIGITS[(rem / 3600) | 0] + ":" + TWO_DIGITS[((rem / 60) | 0) % 60] + ":" + TWO_DIGITS[rem % 60];
  return unit === 3 ? hms + "." + THREE_DIGITS[value - seconds * 1000] + "Z" : hms + "Z";
}

/** [unit, values] when every value is a canonical timestamp of the same precision, else null. */
function timeColumn(vals: unknown[]): [number, number[]] | null {
  let unit: number | null = null;
  const out: number[] = [];
  for (const v of vals) {
    if (typeof v !== "string") return null;
    const t = parseTimestamp(v);
    if (t === null || (unit !== null && t[0] !== unit)) return null;
    unit = t[0];
    out.push(t[1]);
  }
  return unit === null ? null : [unit, out];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isInteger(v: unknown): boolean {
  if (typeof v === "bigint") return true;
  if (typeof v === "number") return Number.isInteger(v) && Number.isSafeInteger(v);
  return false;
}

function looksNumeric(s: string): boolean {
  if (!s || s.length === 0) return false;
  let i = 0;
  if (s[0] === "-") i++;
  const ds = i;
  while (i < s.length && s[i] >= "0" && s[i] <= "9") i++;
  const intDigits = i - ds;
  let frac = 0;
  if (i < s.length && s[i] === ".") {
    i++;
    const fs = i;
    while (i < s.length && s[i] >= "0" && s[i] <= "9") i++;
    frac = i - fs;
    if (frac === 0) return false;
  }
  if (intDigits === 0 && frac === 0) return false;
  if (i < s.length && (s[i] === "e" || s[i] === "E")) {
    i++;
    if (i < s.length && (s[i] === "+" || s[i] === "-")) i++;
    const es = i;
    while (i < s.length && s[i] >= "0" && s[i] <= "9") i++;
    if (i === es) return false;
  }
  return i === s.length;
}

function unsafeChar(ch: string, inWrap: boolean): boolean {
  const code = ch.charCodeAt(0);
  return (
    code < 0x20 ||
    ch === "," ||
    ch === "[" ||
    ch === "]" ||
    ch === "{" ||
    ch === "}" ||
    ch === '"' ||
    ch === "\\" ||
    ch === ";" ||
    (inWrap && (ch === "(" || ch === ")"))
  );
}

/** Leading or trailing space or tab: readers ignore whitespace around unquoted text, as JSON does. */
function edgeSpace(s: string): boolean {
  const a = s[0], b = s[s.length - 1];
  return a === " " || a === "\t" || b === " " || b === "\t";
}

function needsQuoteRaw(s: string, inWrap: boolean, prefix: boolean): boolean {
  if (s.length === 0 || edgeSpace(s)) return true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    // An affix with + $ ^ must be quoted: the decoder reads a prefix up to '$' and a suffix up to '^' or '+'
    if (unsafeChar(ch, inWrap) || (prefix && (ch === "+" || ch === "$" || ch === "^"))) return true;
  }
  return false;
}

function needsQuoteValue(s: string, inWrap: boolean, top: boolean): boolean {
  if (s.length === 0 || edgeSpace(s)) return true;
  // At the top level, text a reader would take for something else (spec 2.3 rule 7.3): a document header, a
  // byte-order mark (every reader drops it) or the typed marker.
  if (top && (s[0] === "@" || s[0] === "\ufeff" || s.startsWith("!JDOGO/"))) return true;
  for (let i = 0; i < s.length; i++) {
    if (unsafeChar(s[i], inWrap)) return true;
  }
  if (s === "~" || s === "true" || s === "false" || s === "null" || s === "^") return true;
  return looksNumeric(s);
}

function quote(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    switch (c) {
      case '"':
        out += '\\"';
        break;
      case "\\":
        out += "\\\\";
        break;
      case "\n":
        out += "\\n";
        break;
      case "\r":
        out += "\\r";
        break;
      case "\t":
        out += "\\t";
        break;
      case "\b":
        out += "\\b";
        break;
      case "\f":
        out += "\\f";
        break;
      default: {
        const code = c.charCodeAt(0);
        if (code < 0x20) {
          out += "\\u00" + code.toString(16).padStart(2, "0");
        } else {
          out += c;
        }
      }
    }
  }
  return out + '"';
}

function writeRawString(s: string, inWrap: boolean): string {
  return needsQuoteRaw(s, inWrap, false) ? quote(s) : s;
}

function writeString(s: string, inWrap: boolean, top: boolean): string {
  return needsQuoteValue(s, inWrap, top) ? quote(s) : s;
}

// Characters that must be quoted in a key: the same set as Java's DocEscaper.UNSAFE_KEY. Header syntax uses
// '=', '@', '?', '+', '^' and '$' as markers, so a key such as '$schema' has to be quoted.
const UNSAFE_KEY_CHARS = new Set([",", "[", "]", "{", "}", "(", ")", '"', "\\", ";", "=", ":", "@", "?", "+", "^", "$"]);

function writeKey(k: string): string {
  if (k.length === 0 || edgeSpace(k)) return quote(k);
  for (let i = 0; i < k.length; i++) {
    const ch = k[i];
    if (ch.charCodeAt(0) < 0x20 || UNSAFE_KEY_CHARS.has(ch)) return quote(k);
  }
  return k;
}

function numToken(n: number | bigint): string {
  if (typeof n === "bigint") return n.toString();
  if (Number.isNaN(n) || !Number.isFinite(n)) return "null";
  let s = n.toString();
  if (s.startsWith("0.")) return s.slice(1);
  if (s.startsWith("-0.")) return "-" + s.slice(2);
  return s;
}

function writeInline(v: unknown, inWrap: boolean, top: boolean): string {
  if (v === null || v === undefined) return "~";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number" || typeof v === "bigint") return numToken(v);
  if (typeof v === "string") return writeString(v, inWrap, top);
  if (Array.isArray(v)) {
    let out = "[";
    for (let i = 0; i < v.length; i++) {
      if (i > 0) out += ","; // ',' as the Java reference codec writes it (decoders accept ',' and ';')
      out += writeInline(v[i], inWrap, false);
    }
    return out + "]";
  }
  if (isPlainObject(v)) {
    let out = "{";
    const entries = Object.entries(v);
    for (let i = 0; i < entries.length; i++) {
      if (i > 0) out += ",";
      out += writeKey(entries[i][0]) + ":" + writeInline(entries[i][1], inWrap, false);
    }
    return out + "}";
  }
  return writeString(String(v), inWrap, top);
}

// ------------------------------------------------------------------ schema builder

function cellCount(fields: Field[]): number {
  let count = 0;
  for (const f of fields) {
    if (f.kind === CONST) continue;
    if (f.kind === OBJ && !f.wrapped && f.sub) count += cellCount(f.sub);
    else count++;
  }
  return count;
}

/**
 * One column order that keeps every row's own key order (as the Java codec does): a topological sort of
 * "a comes before b" taken from each row, ties broken by first appearance. Null if rows disagree.
 */
function collectKeys(maps: Array<Record<string, unknown>>): string[] | null {
  const firstSeen = new Map<string, number>();
  const succ = new Map<string, Set<string>>();
  const indeg = new Map<string, number>();
  for (const m of maps) {
    let prev: string | null = null;
    for (const k of Object.keys(m)) {
      if (!firstSeen.has(k)) {
        firstSeen.set(k, firstSeen.size);
        indeg.set(k, 0);
      }
      if (prev !== null) {
        let nxt = succ.get(prev);
        if (!nxt) { nxt = new Set(); succ.set(prev, nxt); }
        if (!nxt.has(k)) {
          nxt.add(k);
          indeg.set(k, (indeg.get(k) as number) + 1);
        }
      }
      prev = k;
    }
  }
  const ready = [...indeg.entries()].filter(([, d]) => d === 0).map(([k]) => k);
  const order: string[] = [];
  while (ready.length > 0) {
    // Ties by first appearance; the ready list is small, so a linear scan is fine.
    let best = 0;
    for (let i = 1; i < ready.length; i++) {
      if ((firstSeen.get(ready[i]) as number) < (firstSeen.get(ready[best]) as number)) best = i;
    }
    const k = ready.splice(best, 1)[0];
    order.push(k);
    for (const nx of succ.get(k) ?? []) {
      const d = (indeg.get(nx) as number) - 1;
      indeg.set(nx, d);
      if (d === 0) ready.push(nx);
    }
  }
  return order.length === firstSeen.size ? order : null;
}

/** ASCII digits written the way a number is written back: no leading zero (except "0" itself). */
/** sameValue for lists and objects too: same types, same keys in the same order, same items. */
function deepSame(a: unknown, b: unknown): boolean {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepSame(x, b[i]));
  if (a !== null && typeof a === "object") {
    if (b === null || typeof b !== "object" || Array.isArray(b)) return false;
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && deepSame((a as any)[k], (b as any)[k]));
  }
  return typeof a === typeof b && Object.is(a, b);
}

function copyDeep<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copyDeep) as unknown as T;
  if (v !== null && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v as object)) o[k] = copyDeep((v as any)[k]);
    return o as T;
  }
  return v;
}

const BOUNDARY_SEPARATORS = "_-:/.@#";

/** The Java codec's snapSuffix: the longest common suffix after the prefix, cut so that it starts at a
 *  separator ('@company.internal', '/END'), never inside a word or number. */
function snapSuffix(strs: string[], pfxLen: number): string {
  if (strs.length === 0 || strs.some((s) => s.length <= pfxLen)) return "";
  const rest = strs.map((s) => s.slice(pfxLen));
  const k = Math.min(...rest.map((r) => r.length));
  let common = 0;
  while (common < k && rest.every((r) => r[r.length - 1 - common] === rest[0][rest[0].length - 1 - common])) common++;
  if (common === 0) return "";
  const sfx = rest[0].slice(rest[0].length - common);
  for (let i = 0; i < sfx.length; i++) {
    if (BOUNDARY_SEPARATORS.includes(sfx[i])) return sfx.slice(i);
  }
  return "";
}

// ------------------------------------------------------------------ column choices (port of the Java codec's optimizeLeaf)

const isLetter = (c: string) => /\p{L}/u.test(c);
/** Java's Character.isWhitespace(char): Unicode space, line and paragraph separators except the no-break spaces
 * (U+00A0, U+2007, U+202F), plus tab, line feed, U+000B, form feed, carriage return and U+001C..U+001F. */
const isSpace = (c: string) =>
  /[\t\n\v\f\r\u001c-\u001f]/.test(c) || (/[\p{Zs}\p{Zl}\p{Zp}]/u.test(c) && c !== "\u00a0" && c !== "\u2007" && c !== "\u202f");
/** Java's Character.isDigit(char): any decimal digit (Unicode Nd), so '٣' counts and '²' does not. */
const isDecimal = (c: string) => /\p{Nd}/u.test(c);

/** The Java codec's calibrated token estimate: digit runs cost 1 per 3, letter runs 1 per 4, other symbols 1. */
function tokEst(s: string): number {
  let tokens = 0, i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    let j = i;
    if (c >= "0" && c <= "9") {
      while (j < n && s[j] >= "0" && s[j] <= "9") j++;
      tokens += Math.floor((j - i + 2) / 3);
    } else if (isLetter(c)) {
      while (j < n && isLetter(s[j])) j++;
      tokens += Math.max(1, Math.floor((j - i + 2) / 4));
    } else if (isSpace(c)) {
      j++;
    } else {
      j++;
      tokens++;
    }
    i = j;
  }
  return n === 0 ? 0 : Math.max(1, tokens); // as Java: a non-empty value costs at least one token (a lone space too)
}
const tokEstStr = (s: string) => (s.length === 0 ? 1 : tokEst(s) + (needsQuoteRaw(s, false, false) ? 2 : 0));
const rawAffix = (p: string) => (needsQuoteRaw(p, false, true) ? quote(p) : p);
const digitsOf = (x: bigint) => (x < 0n ? (-x).toString().length + 1 : x.toString().length);

/** The Java codec's snapPrefix: the common prefix, cut after its last separator, or after a letter that every
 *  value follows with a digit ('ORD-' in 'ORD-1', 'v' in 'v12'). */
function snapPrefix(strs: string[]): string {
  let lcp = strs[0];
  for (let i = 1; i < strs.length; i++) {
    const s = strs[i];
    let k = 0;
    const m = Math.min(lcp.length, s.length);
    while (k < m && lcp[k] === s[k]) k++;
    if (k === 0) return "";
    lcp = lcp.slice(0, k);
  }
  let best = 0;
  for (let i = 0; i < lcp.length; i++) {
    const c = lcp[i];
    if (BOUNDARY_SEPARATORS.includes(c)) best = i + 1;
    else if (isLetter(c) && strs.every((s) => s.length > i + 1 && isDecimal(s[i + 1]))) best = i + 1;
  }
  if (best > 0) {
    const code = lcp.charCodeAt(best - 1);
    if (code >= 0xd800 && code <= 0xdbff) best--; // never split a surrogate pair
  }
  return lcp.slice(0, best);
}

const canonicalInt = (s: string) => s.length > 0 && s.length <= 17 && /^[0-9]+$/.test(s) && (s.length === 1 || s[0] !== "0");

/** Choose a column form exactly as the Java codec does. Returns true when one was chosen. */
function optimizeLeaf(f: Field, vals: unknown[], o?: Opts): boolean {
  const first = vals[0];
  if (vals.every((v) => deepSame(v, first))) {
    f.kind = CONST;
    f.constVal = first;
    return true;
  }
  if (o?.timeDeltas) {
    const tc = timeColumn(vals);
    if (tc !== null) {
      f.kind = TIME;
      f.timeUnit = tc[0];
      f.delta = true;
      return true;
    }
  }
  const n = vals.length;
  const LIMIT = 1n << 63n;
  if (n >= 4 && vals.every(isInteger)) {
    const nums = vals.map((v) => BigInt(v as number | bigint));
    let prev = 0n;
    const ds = nums.map((x) => { const d = x - prev; prev = x; return d; });
    if (nums.every((x) => x >= -LIMIT && x < LIMIT) && ds.every((d) => d >= -LIMIT && d < LIMIT)) {
      const plain = nums.reduce((a, x) => a + Math.floor((digitsOf(x) + 2) / 3), 0);
      const dc = ds.reduce((a, d) => a + Math.floor((digitsOf(d) + 2) / 3), 0);
      if (dc <= plain * 0.85) {
        f.kind = DELTA;
        f.delta = true;
        return true;
      }
    }
    return false;
  }
  if (!vals.every((v) => typeof v === "string")) return false;
  const strs = vals as string[];
  const distinct = [...new Set(strs)];
  const pfx = snapPrefix(strs);
  const sfx = snapSuffix(strs, pfx.length);
  const canDict = n >= 4 && distinct.length <= 99 && distinct.length * 2 <= n;
  const canAffix = n >= 3 && (pfx.length >= 2 || sfx.length >= 2);
  if (!canDict && !canAffix) return false;
  const plain = strs.reduce((a, v) => a + tokEstStr(v), 0);
  let bestCost = plain * 0.95;
  let best: "dict" | "affix" | null = null;
  let prefixDelta = false;
  if (canDict) {
    const dc = distinct.reduce((a, k) => a + tokEstStr(k) + 1, 0) + n;
    if (dc < bestCost) { bestCost = dc; best = "dict"; }
  }
  if (canAffix) {
    const inner = strs.map((v) => v.slice(pfx.length, v.length - sfx.length));
    let pc = (pfx ? tokEst(rawAffix(pfx)) + 1 : 0) + (sfx ? tokEst(rawAffix(sfx)) + 1 : 0);
    pc += inner.reduce((a, x) => a + tokEstStr(x), 0);
    let pd = Infinity;
    if (!sfx && pfx && inner.every(canonicalInt)) {
      let prev = 0n;
      const ds = inner.map((x) => { const c = BigInt(x); const d = c - prev; prev = c; return d; });
      pd = tokEst(rawAffix(pfx)) + 2 + ds.reduce((a, d) => a + Math.floor((digitsOf(d) + 2) / 3), 0);
    }
    if (pd < pc && pd < bestCost) { bestCost = pd; best = "affix"; prefixDelta = true; }
    else if (pc < bestCost) { bestCost = pc; best = "affix"; prefixDelta = false; }
  }
  if (best === "dict") {
    f.kind = DICT;
    f.dict = distinct;
    f.dictIndex = new Map(distinct.map((k, i) => [k, i]));
    return true;
  }
  if (best === "affix") {
    f.kind = PREFIX;
    f.prefix = pfx || undefined;
    f.suffix = sfx || undefined;
    f.delta = prefixDelta;
    return true;
  }
  return false;
}

function isCanonicalUint(s: string): boolean {
  return s.length <= 17 && /^(0|[1-9][0-9]*)$/.test(s); // at most 17 digits, like Java's canonicalInt
}

function buildFields(maps: Array<Record<string, unknown>>, o: Opts): Field[] | null {
  const keys = collectKeys(maps);
  if (keys === null || keys.length === 0) return null;
  const fields: Field[] = [];

  for (const k of keys) {
    const f: Field = { name: k, kind: ANY };
    const values: unknown[] = maps.map(m => (k in m ? m[k] : ABSENT));
    const nonAbsent = values.filter(v => v !== ABSENT);
    const nonNull = nonAbsent.filter(v => v !== null && v !== undefined);

    let handled = false;
    if (o.nest && nonNull.length > 0) {
      // 1. Nested objects
      if (nonNull.every(isPlainObject)) {
        const subMaps = nonNull as Array<Record<string, unknown>>;
        const sub = buildFields(subMaps, o);
        if (sub && cellCount(sub) > 0) {
          f.kind = OBJ;
          f.sub = sub;
          f.wrapped = values.some(v => v === ABSENT || v === null);
          o.sawNested = true;
          handled = true;
        }
      }
      // 2. Arrays of objects
      if (!handled && nonNull.every(Array.isArray)) {
        const listOfLists = nonNull as unknown[][];
        const allItems: Array<Record<string, unknown>> = [];
        let ok = true;
        let anyItems = false;
        let hasNullItem = false;
        for (const list of listOfLists) {
          for (const item of list) {
            if (item === null || item === undefined) {
              hasNullItem = true;
            } else if (isPlainObject(item)) {
              allItems.push(item);
              anyItems = true;
            } else {
              ok = false;
              break;
            }
          }
          if (!ok) break;
        }
        if (ok && anyItems) {
          const sub = buildFields(allItems, o);
          if (sub && cellCount(sub) > 0) {
            f.kind = ARR;
            f.sub = sub;
            // Items with one cell or less are wrapped as (..), or an empty object would vanish.
            f.wrapped = hasNullItem || cellCount(sub) <= 1;
            o.sawNested = true;
            handled = true;
          }
        }
      }
    }

    if (!handled && o.opt && nonAbsent.length === maps.length && maps.length >= 2) {
      if (optimizeLeaf(f, nonAbsent, o)) {
        fields.push(f);
        continue;
      }
    }

    fields.push(f);
  }

  if (o.opt) collapseGuard(fields, keys, maps);
  return fields;
}

const COLLAPSE_THRESHOLD = 0.5;
const COLLAPSE_SAMPLE_ROWS = 256;

/** Java's applyCollapseGuard: a hoisted prefix or suffix must not leave a column printing the same cells as another
 *  column in half the rows or more (user_77 -> 77 next to id 77); models misread such columns. Tries prefix and
 *  suffix, then suffix only, then prefix only, else writes the values plainly. */
function collapseGuard(fields: Field[], keys: string[], maps: Array<Record<string, unknown>>): void {
  const nRows = Math.min(maps.length, COLLAPSE_SAMPLE_ROWS);
  if (nRows < 2 || fields.length < 2) return;
  const raw = keys.map((k) => maps.slice(0, nRows).map((m) => scalarText(k in m ? m[k] : null)));
  const limit = Math.ceil(nRows * COLLAPSE_THRESHOLD);
  const strip = (s: string | null, p?: string | null, x?: string | null): string | null => {
    if (s === null) return null;
    const start = p ? p.length : 0;
    const end = x ? s.length - x.length : s.length;
    return start > end ? null : s.slice(start, end);
  };
  const collides = (k: number, p?: string | null, x?: string | null): boolean => {
    for (let j = 0; j < fields.length; j++) {
      const g = fields[j];
      if (j === k || !(g.kind === ANY || (g.kind === PREFIX && !g.delta))) continue;
      let hits = 0;
      for (let r = 0; r < nRows; r++) {
        const mine = strip(raw[k][r], p, x);
        const theirs = g.kind === PREFIX ? strip(raw[j][r], g.prefix, g.suffix) : raw[j][r];
        if (mine !== null && mine === theirs && ++hits >= limit) return true;
      }
    }
    return false;
  };
  fields.forEach((f, k) => {
    if (f.kind !== PREFIX || f.delta) return;
    const p = f.prefix, x = f.suffix;
    const cands: Array<[string | undefined, string | undefined]> = [[p, x]];
    if (p && x) cands.push([undefined, x], [p, undefined]);
    for (const [cp, cx] of cands) {
      if (!collides(k, cp, cx)) { f.prefix = cp; f.suffix = cx; return; }
    }
    f.kind = ANY; f.prefix = undefined; f.suffix = undefined;
  });
}

// ------------------------------------------------------------------ table writer

function writeHeaderSpecs(fields: Field[]): string {
  const parts: string[] = [];
  for (const f of fields) {
    let s = writeKey(f.name);
    switch (f.kind) {
      case CONST:
        s += "=" + writeInline(f.constVal, false, false);
        break;
      case OBJ:
        s += (f.wrapped ? "?{" : "{") + writeHeaderSpecs(f.sub || []) + "}";
        break;
      case ARR:
        s += (f.wrapped ? "[]?{" : "[]{") + writeHeaderSpecs(f.sub || []) + "}";
        break;
      case DICT:
        s += "@" + (f.dict || []).map(d => writeRawString(d, false)).join(";");
        break;
      case PREFIX:
        if (f.prefix) s += "^" + (needsQuoteRaw(f.prefix, false, true) ? quote(f.prefix) : f.prefix);
        if (f.suffix) s += "$" + (needsQuoteRaw(f.suffix, false, true) ? quote(f.suffix) : f.suffix);
        if (f.delta) s += "+";
        break;
      case DELTA:
        s += "+";
        break;
      case TIME:
        s += f.timeUnit === 3 ? "+t3" : "+t";
        break;
    }
    parts.push(s);
  }
  return parts.join(",");
}

function writeFields(
  fields: Field[],
  m: Record<string, unknown>,
  started: boolean[],
  inWrap: boolean
): string {
  let out = "";
  for (const f of fields) {
    if (f.kind === CONST) continue;
    const present = f.name in m;
    const v = present ? m[f.name] : ABSENT;

    if (f.kind === OBJ) {
      if (!f.wrapped) {
        out += writeFields(f.sub || [], (v as Record<string, unknown>) || {}, started, inWrap);
      } else {
        if (started[0]) out += ",";
        started[0] = true;
        if (v === ABSENT) {
          // empty
        } else if (v === null || v === undefined) {
          out += "~";
        } else {
          out += "(" + writeFields(f.sub || [], v as Record<string, unknown>, [false], true) + ")";
        }
      }
    } else if (f.kind === ARR) {
      if (started[0]) out += ",";
      started[0] = true;
      if (v === ABSENT) {
        // empty
      } else if (v === null || v === undefined) {
        out += "~";
      } else {
        out += "[";
        const arr = v as unknown[];
        for (let i = 0; i < arr.length; i++) {
          if (i > 0) out += ";";
          const item = arr[i];
          if (f.wrapped) {
            if (item === null || item === undefined) out += "~";
            else out += "(" + writeFields(f.sub || [], item as Record<string, unknown>, [false], true) + ")";
          } else {
            out += writeFields(f.sub || [], (item as Record<string, unknown>) || {}, [false], inWrap);
          }
        }
        out += "]";
      }
    } else {
      if (started[0]) out += ",";
      started[0] = true;
      if (v !== ABSENT) {
        if (!inWrap && f.kind === ANY && f.prevVal !== undefined && f.prevVal !== null && Object.is(v, f.prevVal) && isRepeatShorter(v)) {
          out += "^";
        } else {
          out += writeLeaf(f, v, inWrap);
          f.prevVal = v;
        }
      }
    }
  }
  return out;
}

/**
 * Whether the ditto mark '^' is worth writing for a repeated value. Never for booleans: tokenizers
 * merge ",true" into one token while ",^," splits into two or three. Integers from two digits;
 * other numbers always, as in the Python and Java SDKs.
 */
function isRepeatShorter(v: unknown): boolean {
  if (typeof v === "string") {
    return v.length > 1 || needsQuoteValue(v, false, false);
  }
  if (typeof v === "boolean") return false;
  if (typeof v === "bigint") return v <= -10n || v >= 10n;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) return true;
    return v <= -10 || v >= 10;
  }
  return false;
}

function writeLeaf(f: Field, v: unknown, inWrap: boolean): string {
  if (f.kind === DICT) {
    return String(f.dictIndex?.get(v as string) ?? 0);
  }
  if (f.kind === PREFIX) {
    const s = String(v);
    const suf = s.slice(f.prefix?.length || 0, s.length - (f.suffix?.length || 0));
    if (f.delta) {
      const cur = BigInt(suf);
      const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
      const diff = f.prev === undefined ? cur : cur - prev;
      f.prev = cur;
      return diff.toString();
    }
    // Readers take a leading '~' as null and a lone '^' as "same as above" in affix columns too
    if (suf.startsWith("~") || suf.startsWith("^")) return quote(suf);
    return writeRawString(suf, inWrap);
  }
  if (f.kind === DELTA) {
    const cur = BigInt(v as number | bigint);
    const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
    const diff = f.prev === undefined ? cur : cur - prev;
    f.prev = cur;
    return diff.toString();
  }
  if (f.kind === TIME) {
    const t = parseTimestamp(v as string) as [number, number]; // checked when the column form was chosen
    const cur = t[1];
    const diff = f.prev === undefined ? cur : cur - (f.prev as number);
    f.prev = cur;
    return String(diff);
  }
  return writeInline(v, inWrap, false);
}

function encodeTable(
  prefix: string,
  fields: Field[],
  maps: Array<Record<string, unknown>>,
  keys: string[] | null
): string | null {
  for (const f of fields) { f.prev = undefined; f.prevVal = undefined; f.prevSize = 0; }
  let out = prefix + writeHeaderSpecs(fields);
  for (let i = 0; i < maps.length; i++) {
    out += "\n";
    const started = [false];
    if (keys !== null) {
      out += writeRawString(keys[i], false);
      started[0] = true;
    }
    const row = writeFields(fields, maps[i], started, false);
    if (keys === null && row.length === 0) return null; // a blank row would be ambiguous, as in Java
    out += row;
  }
  return out;
}

function encodeMatrix(coll: unknown[][]): string | null {
  // As in Java: every row non-empty and scalar only, or the matrix form would lose data.
  for (const row of coll) {
    if (row.length === 0 || row.some((x) => Array.isArray(x) || (x !== null && typeof x === "object"))) return null;
  }
  let out = "@[]";
  for (const row of coll) {
    out += "\n";
    out += row.map(cell => writeInline(cell, false, false)).join(",");
  }
  return out;
}

function encodeWith(v: unknown, o: Opts): string | null {
  if (Array.isArray(v)) {
    if (v.length === 0) return null;
    if (v.every(isPlainObject)) {
      const maps = v as Array<Record<string, unknown>>;
      const fields = buildFields(maps, o);
      if (!fields || cellCount(fields) === 0) return null;
      return encodeTable("@", fields, maps, null);
    }
    if (v.length >= 2 && v.every(Array.isArray)) {
      return encodeMatrix(v as unknown[][]);
    }
    return null;
  }
  if (isPlainObject(v)) {
    const entries = Object.entries(v);
    if (entries.length === 0) return null;
    if (entries.length >= 2 && entries.every(([, val]) => isPlainObject(val))) {
      const maps = entries.map(([, val]) => val as Record<string, unknown>);
      const fields = buildFields(maps, o);
      if (fields && cellCount(fields) > 0) {
        return encodeTable("@{}", fields, maps, entries.map(([k]) => k));
      }
    }
    const one = [v];
    const fields = buildFields(one, o);
    if (!fields || cellCount(fields) === 0) return null;
    return encodeTable("@=", fields, one, null);
  }
  return null;
}

/** One value on one line, readable on its own by decode(); a string that would start a document is quoted. */
export function encodeValue(v: unknown): string {
  return writeInline(v, false, true);
}

export function encode(v: unknown, options: EncodeOptions = {}): string {
  const timeDeltas = options.timeDeltas === true;
  const o: Opts = { nest: true, opt: true, timeDeltas };
  let best = encodeWith(v, o);
  if (best !== null && o.sawNested) {
    const flat = encodeWith(v, { nest: false, opt: true, timeDeltas });
    if (flat !== null && flat.length < best.length) best = flat;
  }
  if (best === null || best.length < 256) {
    const inline = writeInline(v, false, true);
    if (best === null || inline.length <= best.length) best = inline;
  }
  return best;
}

// ------------------------------------------------------------------ decoder

/** Spec 2.3.2 rule 8.2: characters a document may copy through constants, dictionaries, prefixes, suffixes and '^'. */
export const DEFAULT_MAX_EXPANSION = 50_000_000;

class Cursor {
  s: string;
  maxDepth: number;
  maxCollection: number;
  maxExpansion: number;
  expansion: number = 0;
  p: number = 0;
  depth: number = 0;

  constructor(s: string, maxDepth: number, maxCollection: number, maxExpansion: number = DEFAULT_MAX_EXPANSION) {
    this.s = s;
    this.maxDepth = maxDepth;
    this.maxCollection = maxCollection;
    this.maxExpansion = maxExpansion;
  }

  /** Counts a copied value (spec 2.3.2 rule 8.1) and fails past the expansion limit (rule 8.2). */
  copy(size: number): void {
    this.expansion += size;
    if (this.expansion > this.maxExpansion) {
      throw new LimitError(
        `Maximum expansion exceeded: more than ${this.maxExpansion} characters copied by constants, dictionaries, prefixes, suffixes and '^' cells`
      );
    }
  }

  eof(): boolean {
    return this.p >= this.s.length;
  }
  peek(): string {
    return this.s[this.p];
  }
  expect(c: string): void {
    if (c === "\n" && this.s.startsWith("\r\n", this.p)) this.p++; // Windows line endings, as Java accepts them
    if (this.eof() || this.s[this.p] !== c) {
      throw this.err(`expected '${c}'`);
    }
    this.p++;
  }
  err(msg: string): Error {
    return new DecodeError(`Invalid JDogo document at offset ${this.p}: ${msg}`);
  }
  enter(): void {
    if (++this.depth > this.maxDepth) {
      throw new LimitError(`Maximum deserialization depth exceeded: ${this.depth} > ${this.maxDepth}`);
    }
  }
  leave(): void {
    this.depth--;
  }
}

const QUOTE_OR_ESCAPE = /["\\]/g;

function parseQuoted(c: Cursor): string {
  c.expect('"');
  const s = c.s;
  let out = "";
  let p = c.p;
  // Copy the runs between escapes in one slice each: appending one character at a time made a long string
  // decode at about 5 MB/s.
  for (;;) {
    QUOTE_OR_ESCAPE.lastIndex = p;
    const m = QUOTE_OR_ESCAPE.exec(s);
    if (m === null) {
      c.p = s.length;
      throw c.err("unterminated quoted string");
    }
    const at = m.index;
    if (at > p) out += s.slice(p, at);
    if (s.charCodeAt(at) === 34) {
      c.p = at + 1;
      return out;
    }
    c.p = at + 1;
    if (c.eof()) throw c.err("unterminated string escape");
    const esc = c.peek();
    c.p++;
    switch (esc) {
      case '"':
      case "\\":
      case "/":
        out += esc;
        break;
      case "b":
        out += "\b";
        break;
      case "f":
        out += "\f";
        break;
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "t":
        out += "\t";
        break;
      case "u": {
        const hex = s.slice(c.p, c.p + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw c.err("invalid unicode escape");
        c.p += 4;
        out += String.fromCharCode(parseInt(hex, 16));
        break;
      }
      default:
        throw c.err(`invalid escape \\${esc}`); // as Java and Python: only JSON escapes are allowed
    }
    p = c.p;
  }
}

/**
 * A bare value runs to the next ',', ']', '}', ';' or line end (and ')' inside a wrap), as in Java:
 * ':' and brackets inside it are text (timestamps, URLs, "key: value").
 */
/** Whitespace between tokens means nothing, as in JSON: spaces and tabs, and line breaks inside brackets. */
function skipWs(c: Cursor, newlines = false): void {
  const s = c.s, n = s.length;
  let p = c.p;
  while (p < n) {
    const ch = s[p];
    if (ch === " " || ch === "\t" || (newlines && (ch === "\n" || ch === "\r"))) p++;
    else break;
  }
  c.p = p;
}

/** The length of s[start, end) without the spaces and tabs at its end (rule 8.1: text as written). */
function writtenSize(s: string, start: number, end: number): number {
  let code: number;
  while (end > start && ((code = s.charCodeAt(end - 1)) === 32 || code === 9)) end--;
  return end - start;
}

/** Without a regex: this runs on every bare token. */
function trimEnd(t: string): string {
  let e = t.length;
  if (e === 0) return t;
  let ch = t.charCodeAt(e - 1);
  if (ch !== 32 && ch !== 9) return t;
  while (e > 0 && ((ch = t.charCodeAt(e - 1)) === 32 || ch === 9)) e--;
  return t.slice(0, e);
}

/** Whether the first non-whitespace character is '@', without copying the text. */
function startsWithHeader(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13) return ch === 64;
  }
  return false;
}

function parseValueToken(c: Cursor, inWrap: boolean): string {
  const start = c.p;
  while (!c.eof()) {
    const ch = c.peek();
    if (ch === "," || ch === "\n" || ch === "\r" || ch === "]" || ch === "}" || ch === ";" || (inWrap && ch === ")")) break;
    c.p++;
  }
  let e = c.p, code: number;
  while (e > start && ((code = c.s.charCodeAt(e - 1)) === 32 || code === 9)) e--; // trailing spaces are not text
  return c.s.slice(start, e);
}

function parseToken(c: Cursor, inWrap: boolean): string {
  const start = c.p;
  while (!c.eof()) {
    const ch = c.peek();
    if (
      ch === "," ||
      ch === "\n" ||
      ch === "\r" ||
      ch === "[" ||
      ch === "]" ||
      ch === "{" ||
      ch === "}" ||
      ch === ":" ||
      ch === ";" ||
      (inWrap && (ch === "(" || ch === ")"))
    ) {
      break;
    }
    c.p++;
  }
  return trimEnd(c.s.slice(start, c.p));
}

/** One value, with the whitespace around it skipped (line breaks too when newlines, inside brackets). */
function parseValue(c: Cursor, inWrap: boolean, newlines = false): unknown {
  if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, newlines);
  const v = parseValueRaw(c, inWrap);
  if (v !== ABSENT && c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, newlines);
  return v;
}

function parseValueRaw(c: Cursor, inWrap: boolean): unknown {
  if (c.eof()) return ABSENT;
  const ch = c.peek();
  if (
    ch === "," ||
    ch === "\n" ||
    ch === "\r" ||
    ch === "]" ||
    ch === "}" ||
    ch === ";" ||
    (inWrap && ch === ")")
  ) {
    return ABSENT;
  }
  if (ch === '"') return parseQuoted(c);
  if (ch === "[") {
    c.enter();
    c.p++;
    const list: unknown[] = [];
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
    while (!c.eof() && c.peek() !== "]") {
      if (list.length >= c.maxCollection) throw new LimitError("Maximum collection size exceeded");
      const v = parseValueRaw(c, inWrap); // whitespace before it is already skipped
      if (v === ABSENT) throw c.err("empty array element"); // as Java: never invent a null
      list.push(v);
      if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
      if (!c.eof() && (c.peek() === ";" || c.peek() === ",")) {
        c.p++;
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
        if (!c.eof() && c.peek() === "]") throw c.err("empty array element"); // trailing comma, as Java rejects it
        continue;
      }
      break;
    }
    c.expect("]");
    c.leave();
    return list;
  }
  if (ch === "{") {
    c.enter();
    c.p++;
    const obj: Record<string, unknown> = {};
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
    while (!c.eof() && c.peek() !== "}") {
      let key: string;
      if (c.peek() === '"') {
        key = parseQuoted(c);
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
      } else {
        const start = c.p; // as Java: an unquoted key runs to the ':'
        while (!c.eof() && c.peek() !== ":") c.p++;
        key = c.s.slice(start, c.p).replace(/[ \t\r\n]+$/, "");
      }
      c.expect(":");
      if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
      const v = parseValueRaw(c, inWrap);
      if (v === ABSENT) throw c.err("empty object value"); // as Java: never invent a null
      obj[key] = v;
      if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
      if (!c.eof() && c.peek() === ",") {
        c.p++;
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c, true);
        if (!c.eof() && c.peek() === "}") throw c.err("trailing comma in object"); // as Java
        continue;
      }
      break;
    }
    c.expect("}");
    c.leave();
    return obj;
  }

  const tok = parseValueToken(c, inWrap);
  if (tok === "~") return null;
  if (tok === "true") return true;
  if (tok === "false") return false;
  if (tok === "null") return null;
  if (looksNumeric(tok)) {
    if (/^-?\d+$/.test(tok)) {
      const num = Number(tok);
      return Number.isSafeInteger(num) ? num : BigInt(tok);
    }
    return finiteNumber(tok, c);
  }
  return tok;
}

/** A number too large for a 64-bit float (1e400) is an error, not Infinity, which is not a JSON value. */
function finiteNumber(tok: string, c: Cursor): number {
  const f = Number(tok);
  if (!Number.isFinite(f)) throw c.err(`number out of range: ${tok.slice(0, 40)}`);
  return f;
}

function parseSpecs(c: Cursor): Field[] {
  c.enter();
  const fields: Field[] = [];
  while (true) {
    fields.push(parseSpec(c));
    if (!c.eof() && c.peek() === ",") {
      c.p++;
      continue;
    }
    break;
  }
  c.leave();
  return fields;
}

function parseSpec(c: Cursor): Field {
  let name: string;
  skipWs(c);
  if (!c.eof() && c.peek() === '"') {
    name = parseQuoted(c);
    skipWs(c);
  } else {
    const start = c.p;
    while (!c.eof() && "{[?=@+^$,}\n\r".indexOf(c.peek()) < 0) c.p++;
    name = trimEnd(c.s.slice(start, c.p));
    if (name.length === 0) throw c.err("expected a field name"); // as Java; an empty name must be written as ""
  }

  const f: Field = { name, kind: ANY };
  if (c.eof()) return f;

  const ch = c.peek();
  switch (ch) {
    case "{": {
      c.p++;
      f.kind = OBJ;
      f.sub = parseSpecs(c);
      c.expect("}");
      break;
    }
    case "?": {
      c.p++;
      c.expect("{");
      f.kind = OBJ;
      f.wrapped = true;
      f.sub = parseSpecs(c);
      c.expect("}");
      break;
    }
    case "[": {
      c.p++;
      c.expect("]");
      if (!c.eof() && c.peek() === "?") {
        c.p++;
        f.wrapped = true;
      }
      c.expect("{");
      f.kind = ARR;
      f.sub = parseSpecs(c);
      c.expect("}");
      break;
    }
    case "=": {
      c.p++;
      skipWs(c);
      const start = c.p;
      const v = parseValueRaw(c, false);
      if (v === ABSENT) throw c.err("empty constant");
      f.constSize = writtenSize(c.s, start, c.p);
      skipWs(c);
      f.kind = CONST;
      f.constVal = v;
      break;
    }
    case "@": {
      c.p++;
      f.kind = DICT;
      f.dict = [];
      f.dictSizes = [];
      while (true) {
        // Read like Java's readRaw: up to , ] } ; or the line end; ':' and brackets are text.
        const start = c.p;
        f.dict.push(c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, false));
        f.dictSizes.push(writtenSize(c.s, start, c.p));
        if (!c.eof() && c.peek() === ";") {
          c.p++;
          continue;
        }
        break;
      }
      break;
    }
    case "^":
    case "$":
    case "+": {
      // Affix modifiers in any order, as the Java codec writes them: ^prefix, $suffix, + (delta).
      while (!c.eof() && (c.peek() === "^" || c.peek() === "$" || c.peek() === "+")) {
        const mod = c.peek();
        c.p++;
        if (mod === "+") {
          if (!c.eof() && c.peek() === "t") {
            // '+t' / '+t3' (spec 2.2): a column of UTC timestamps stored as differences. It stands alone.
            if (f.kind === PREFIX) throw c.err("'+t' cannot follow a prefix or suffix");
            c.p++;
            f.timeUnit = 0;
            if (!c.eof() && c.peek() === "3") { c.p++; f.timeUnit = 3; }
            f.kind = TIME;
            f.delta = true;
            if (!c.eof() && (c.peek() === "^" || c.peek() === "$" || c.peek() === "+")) throw c.err("'+t' takes no other modifier");
            break;
          }
          if (f.kind !== PREFIX) f.kind = DELTA;
          f.delta = true;
          continue;
        }
        f.kind = PREFIX;
        let val: string;
        if (!c.eof() && c.peek() === '"') {
          const start = c.p;
          val = parseQuoted(c);
          f.affixSize = (f.affixSize ?? 0) + (c.p - start);
        } else {
          const stop = "+,}\n\r;" + (mod === "^" ? "$" : "^");
          const start = c.p;
          while (!c.eof() && stop.indexOf(c.peek()) < 0) c.p++;
          val = trimEnd(c.s.slice(start, c.p));
          f.affixSize = (f.affixSize ?? 0) + val.length;
        }
        if (mod === "^") f.prefix = val;
        else f.suffix = val;
      }
      break;
    }
    default:
      break;
  }
  return f;
}

function parseFields(
  c: Cursor,
  fields: Field[],
  target: Record<string, unknown>,
  started: boolean[],
  inWrap: boolean
): void {
  for (const f of fields) {
    if (f.kind === CONST) {
      c.copy(f.constSize ?? 0);
      target[f.name] = copyDeep(f.constVal); // each row gets its own copy of a constant list or object
      continue;
    }
    if (f.kind === OBJ && !f.wrapped) {
      // An unwrapped object writes no separator of its own: its fields are cells of this row.
      // (Consuming a ',' here as well swallowed one empty cell and shifted every later value.)
      const sub: Record<string, unknown> = {};
      parseFields(c, f.sub || [], sub, started, inWrap);
      target[f.name] = sub;
      continue;
    }
    if (started[0]) {
      if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c);
      c.expect(","); // as Java: every cell after the first needs its ',', so a cut-off row is an error
    }
    started[0] = true;
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c);

    if (f.kind === OBJ) {
      if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
        // absent
      } else if (c.peek() === "~") {
        c.p++;
        target[f.name] = null;
      } else if (c.peek() === "(") {
        c.p++;
        const sub: Record<string, unknown> = {};
        parseFields(c, f.sub || [], sub, [false], true);
        c.expect(")");
        target[f.name] = sub;
      }
    } else if (f.kind === ARR) {
      if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
        // absent
      } else if (c.peek() === "~") {
        c.p++;
        target[f.name] = null;
      } else if (c.peek() === "[") {
        c.p++;
        const list: unknown[] = [];
        // As Java: '[]' is empty; otherwise every item up to ']' is read, one per ';'. A wrapped item is
        // '(...)' or '~' (anything else is an error, not skipped); an unwrapped item may be empty.
        if (!c.eof() && c.peek() === "]") {
          c.p++;
        } else {
          while (true) {
            if (list.length >= c.maxCollection) throw new LimitError("Maximum collection size exceeded");
            if (f.wrapped) {
              if (!c.eof() && c.peek() === "~") {
                c.p++;
                list.push(null);
              } else {
                c.expect("(");
                const sub: Record<string, unknown> = {};
                parseFields(c, f.sub || [], sub, [false], true);
                c.expect(")");
                list.push(sub);
              }
            } else {
              const sub: Record<string, unknown> = {};
              parseFields(c, f.sub || [], sub, [false], inWrap);
              list.push(sub);
            }
            if (!c.eof() && c.peek() === ";") {
              c.p++;
              continue;
            }
            c.expect("]");
            break;
          }
        }
        target[f.name] = list;
      }
    } else {
      // An empty cell (field absent) ends at ',' or the line, or at ';' / ']' inside a list item
      // and ')' inside a wrap.
      const ch = c.eof() ? "" : c.peek();
      if (c.eof() || ch === "," || ch === "\n" || ch === "\r" || ch === ";" || ch === "]" || (inWrap && ch === ")")) {
        // absent
      } else {
        const v = parseLeaf(c, f, inWrap);
        if (v !== ABSENT) target[f.name] = v;
      }
    }
  }
  if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c);
}

function parseLeaf(c: Cursor, f: Field, inWrap: boolean): unknown {
  if (f.kind === DICT) {
    const idxTok = parseToken(c, inWrap);
    // As Java: an index outside the dictionary is an error, not a value.
    if (!/^[0-9]+$/.test(idxTok) || Number(idxTok) >= (f.dict?.length ?? 0)) throw c.err(`dictionary index out of range: ${idxTok}`);
    const i = Number(idxTok);
    c.copy((f.dictSizes as number[])[i]);
    return (f.dict as string[])[i];
  }
  if (f.kind === PREFIX) {
    if (!c.eof() && c.peek() === "~") {
      c.p++;
      return null;
    }
    c.copy(f.affixSize ?? 0);
    if (f.delta) {
      const diffTok = parseToken(c, inWrap);
      const diff = deltaInt(diffTok, c);
      const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
      const cur = addDelta(f.prev === undefined ? undefined : prev, diff, c);
      f.prev = cur;
      return (f.prefix || "") + cur.toString() + (f.suffix || "");
    }
    const mid = c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, inWrap);
    return (f.prefix || "") + mid + (f.suffix || "");
  }
  if (f.kind === DELTA) {
    const diffTok = parseToken(c, inWrap);
    const diff = deltaInt(diffTok, c);
    const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
    const cur = addDelta(f.prev === undefined ? undefined : prev, diff, c);
    f.prev = cur;
    const num = Number(cur);
    return Number.isSafeInteger(num) ? num : cur;
  }
  if (f.kind === TIME) return parseTimeCell(c, f, inWrap);
  if (!inWrap && c.peek() === "^") {
    let q = c.p + 1;
    while (q < c.s.length && (c.s[q] === " " || c.s[q] === "\t")) q++;
    const nextChar = q < c.s.length ? c.s[q] : "";
    if (q >= c.s.length || nextChar === "," || nextChar === "]" || nextChar === "}" || nextChar === ";" || nextChar === "\n" || nextChar === "\r" || (inWrap && nextChar === ")")) {
      c.p++;
      c.copy(f.prevSize ?? 0);
      return f.prevVal;
    }
  }
  const start = c.p;
  const v = parseValueRaw(c, inWrap); // parseFields has skipped the spaces before the cell
  if (v !== ABSENT) {
    f.prevVal = v;
    f.prevSize = writtenSize(c.s, start, c.p);
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c);
  }
  return v;
}

/**
 * A difference cell: an optional '-' and ASCII digits, as Java reads it. BigInt() also takes '+50', ' 50' and
 * '0x10', which no writer produces.
 */
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;
const SAFE_LO = -(2n ** 53n);
const SAFE_HI = 2n ** 53n;

/**
 * One '+t' / '+t3' cell. A valid running value is below 2^48 (milliseconds up to 9999-12-31), so when the cell
 * has at most 15 digits and the previous value is a valid timestamp, plain Number arithmetic is exact and the
 * BigInt path (64-bit checks) cannot fail: both give the same value and the same errors. Longer cells take
 * the BigInt path.
 */
function parseTimeCell(c: Cursor, f: Field, inWrap: boolean): string {
  const diffTok = parseToken(c, inWrap);
  let cur: number;
  if (diffTok.length <= 16 && INT_TOKEN_RE.test(diffTok) && (diffTok.length <= 15 || diffTok.charCodeAt(0) === 45)) {
    cur = (f.prev === undefined ? 0 : (f.prev as number)) + Number(diffTok);
  } else {
    const diff = deltaInt(diffTok, c);
    const big = addDelta(f.prev === undefined ? undefined : BigInt(f.prev), diff, c);
    if (!(big > SAFE_LO && big < SAFE_HI)) throw c.err("timestamp out of range");
    cur = Number(big);
  }
  const text = formatTimeCached(f, cur);
  if (text === null) throw c.err("timestamp out of range");
  f.prev = cur;
  return text;
}

/** The running value of a difference column; as Java, outside 64 bits is an error. */
function addDelta(prev: bigint | undefined, diff: bigint, c: Cursor): bigint {
  const cur = prev === undefined ? diff : prev + diff;
  const lo = INT64_MIN, hi = INT64_MAX;
  if (diff < lo || diff > hi || cur < lo || cur > hi) throw c.err("integer out of range");
  return cur;
}

const INT_TOKEN_RE = /^-?[0-9]+$/;

function deltaInt(tok: string, c: Cursor): bigint {
  if (!INT_TOKEN_RE.test(tok)) throw c.err(`expected integer, got ${JSON.stringify(tok.slice(0, 40))}`);
  return BigInt(tok);
}

const HYBRID_NUMBER_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;

function readHybridScalar(c: Cursor, denseCell: boolean): unknown {
  if (c.eof()) throw c.err("missing value");
  const ch = c.peek();
  if (ch === '"') return parseQuoted(c);
  // Ends at the bracket: the space after it separates the next field (spec 2.3 rule 7.1).
  if (!denseCell && (ch === "{" || ch === "[")) return parseValueRaw(c, false);
  const start = c.p;
  while (!c.eof()) {
    const x = c.peek();
    if (x === " " || x === "\n" || (denseCell && x === ",")) break;
    c.p++;
  }
  const tok = c.s.slice(start, c.p);
  if (!tok) throw c.err("empty value");
  if (tok === "~") return null;
  if (tok === "true") return true;
  if (tok === "false") return false;
  if (HYBRID_NUMBER_RE.test(tok)) {
    if (/^-?\d+$/.test(tok)) {
      const num = Number(tok);
      return Number.isSafeInteger(num) ? num : BigInt(tok);
    }
    return finiteNumber(tok, c);
  }
  return tok;
}

/** Hybrid rows: '@:a,b' then per line the a,b cells as CSV, then ' name=value' for each other field. */
function decodeHybrid(c: Cursor): Array<Record<string, unknown>> {
  c.p = 2;
  const dense: string[] = [];
  while (!c.eof() && c.peek() !== "\n") {
    const st = c.p;
    while (!c.eof() && c.peek() !== "," && c.peek() !== "\n") c.p++;
    dense.push(c.s.slice(st, c.p));
    if (!c.eof() && c.peek() === ",") c.p++;
  }
  const rows: Array<Record<string, unknown>> = [];
  while (!c.eof()) {
    c.expect("\n");
    if (rows.length >= c.maxCollection) throw new LimitError("Maximum collection size exceeded");
    const row: Record<string, unknown> = {};
    dense.forEach((name, i) => {
      if (i > 0) c.expect(",");
      row[name] = readHybridScalar(c, true);
    });
    let first = dense.length === 0;
    while (!c.eof() && c.peek() !== "\n") {
      if (!first) c.expect(" ");
      first = false;
      const st = c.p;
      while (!c.eof() && c.peek() !== "=" && c.peek() !== " " && c.peek() !== "\n") c.p++;
      const key = c.s.slice(st, c.p);
      if (!key) throw c.err("empty field name");
      c.expect("=");
      row[key] = readHybridScalar(c, false);
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Decode a JDogo document. Limits match the other SDKs and the spec (depth 64, 100,000 items).
 * Bad input always throws a plain Error, even when a caller raises maxDepth past the JavaScript stack.
 */
export function decode(
  text: string,
  maxDepth: number = 64,
  maxCollection: number = 100_000,
  maxExpansion: number = DEFAULT_MAX_EXPANSION
): unknown {
  try {
    return decodeDocument(text, maxDepth, maxCollection, maxExpansion);
  } catch (e) {
    if (e instanceof RangeError) throw new DecodeError("Invalid JDogo document: nesting is too deep for this JavaScript stack");
    throw e;
  }
}

function decodeDocument(text: string, maxDepth: number, maxCollection: number, maxExpansion: number): unknown {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // a byte-order mark is not part of the document
  let end = text.length;
  while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r")) end--;
  const s = end === text.length ? text : text.slice(0, end);
  if (!s || /^[ \t\r\n]*$/.test(s)) return null; // empty or whitespace only reads as nothing

  const c = new Cursor(s, maxDepth, maxCollection, maxExpansion);
  if (!startsWithHeader(s)) {
    const v = parseValue(c, false, true);
    if (v === ABSENT) throw c.err("empty value");
    if (!c.eof()) throw c.err("unexpected trailing data");
    return v;
  }

  c.p = 1;
  if (s.startsWith(":", 1)) return decodeHybrid(c);
  if (s.startsWith("[]", 1)) {
    c.p = 3;
    const rows: unknown[][] = [];
    while (!c.eof()) {
      c.expect("\n");
      if (rows.length >= c.maxCollection) throw new LimitError("Maximum collection size exceeded");
      const row: unknown[] = [];
      while (true) {
        const v = parseValue(c, false);
        if (v === ABSENT) throw c.err("empty matrix cell");
        row.push(v);
        if (!c.eof() && c.peek() === ",") {
          c.p++;
          continue;
        }
        break;
      }
      rows.push(row);
    }
    return rows;
  }

  let mode = 0; // 0 list, 1 single object, 2 keyed map
  if (s.startsWith("=", 1)) {
    mode = 1;
    c.p = 2;
  } else if (s.startsWith("{}", 1)) {
    mode = 2;
    c.p = 3;
  }

  const fields = parseSpecs(c);
  for (const f of fields) { f.prev = undefined; f.prevVal = undefined; f.prevSize = 0; }

  if (mode === 0) {
    const rows: unknown[] = [];
    while (!c.eof()) {
      c.expect("\n");
      if (rows.length >= c.maxCollection) throw new LimitError("Maximum collection size exceeded");
      const row: Record<string, unknown> = {};
      parseFields(c, fields, row, [false], false);
      rows.push(row);
    }
    return rows;
  }

  if (mode === 1) {
    if (!c.eof()) {
      c.expect("\n");
      const obj: Record<string, unknown> = {};
      parseFields(c, fields, obj, [false], false);
      if (!c.eof()) throw c.err("unexpected trailing data"); // as Java: nothing may follow the one row
      return obj;
    }
    throw c.err("a single-object document ('@=') needs its row"); // as Java; '{}' is written inline
  }

  // mode 2: keyed
  const map: Record<string, unknown> = {};
  while (!c.eof()) {
    c.expect("\n");
    if (Object.keys(map).length >= c.maxCollection) throw new LimitError("Maximum collection size exceeded");
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c);
    const key = c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, false); // like Java readRaw: ':' is text
    const row: Record<string, unknown> = {};
    parseFields(c, fields, row, [true], false);
    map[key] = row;
  }
  return map;
}

export function* iterDecode(text: string, maxDepth: number = 64, maxExpansion: number = DEFAULT_MAX_EXPANSION): Generator<unknown> {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let end = text.length;
  while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r")) end--;
  const s = end === text.length ? text : text.slice(0, end);
  if (!s || /^[ \t\r\n]*$/.test(s)) return;

  const c = new Cursor(s, maxDepth, 100_000_000, maxExpansion);
  if (!startsWithHeader(s)) {
    const v = parseValue(c, false, true);
    if (v === ABSENT) throw c.err("empty value");
    if (!c.eof()) throw c.err("unexpected trailing data");
    if (Array.isArray(v)) {
      for (const item of v) yield item;
    } else {
      yield v;
    }
    return;
  }

  c.p = 1;
  if (s.startsWith(":", 1)) {
    const dense: string[] = [];
    c.p = 2;
    while (!c.eof() && c.peek() !== "\n") {
      if (dense.length > 0) c.expect(",");
      const st = c.p;
      while (!c.eof() && c.peek() !== "," && c.peek() !== "\n") c.p++;
      const name = c.s.slice(st, c.p);
      if (!name) throw c.err("empty dense column name");
      dense.push(name);
    }
    while (!c.eof()) {
      c.expect("\n");
      const row: Record<string, unknown> = {};
      dense.forEach((name, i) => {
        if (i > 0) c.expect(",");
        row[name] = readHybridScalar(c, true);
      });
      let first = dense.length === 0;
      while (!c.eof() && c.peek() !== "\n") {
        if (!first) c.expect(" ");
        first = false;
        const st = c.p;
        while (!c.eof() && c.peek() !== "=" && c.peek() !== " " && c.peek() !== "\n") c.p++;
        const key = c.s.slice(st, c.p);
        if (!key) throw c.err("empty field name");
        c.expect("=");
        row[key] = readHybridScalar(c, false);
      }
      yield row;
    }
    return;
  }

  if (s.startsWith("[]", 1)) {
    c.p = 3;
    while (!c.eof()) {
      c.expect("\n");
      const row: unknown[] = [];
      while (true) {
        const v = parseValue(c, false);
        if (v === ABSENT) throw c.err("empty matrix cell");
        row.push(v);
        if (!c.eof() && c.peek() === ",") {
          c.p++;
          continue;
        }
        break;
      }
      yield row;
    }
    return;
  }

  let mode = 0; // 0 list, 1 single object, 2 keyed map
  if (s.startsWith("=", 1)) {
    mode = 1;
    c.p = 2;
  } else if (s.startsWith("{}", 1)) {
    mode = 2;
    c.p = 3;
  }

  const fields = parseSpecs(c);
  for (const f of fields) { f.prev = undefined; f.prevVal = undefined; f.prevSize = 0; }

  if (mode === 0) {
    while (!c.eof()) {
      c.expect("\n");
      const row: Record<string, unknown> = {};
      c.expansion = 0; // per row in a streaming reader (spec 2.3.2 rule 8.2)
      parseFields(c, fields, row, [false], false);
      yield row;
    }
    return;
  }

  if (mode === 1) {
    if (!c.eof()) {
      c.expect("\n");
      const obj: Record<string, unknown> = {};
      parseFields(c, fields, obj, [false], false);
      if (!c.eof()) throw c.err("unexpected trailing data"); // as Java: nothing may follow the one row
      yield obj;
      return;
    }
    throw c.err("a single-object document ('@=') needs its row");
  }

  // mode 2: keyed
  while (!c.eof()) {
    c.expect("\n");
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32) skipWs(c);
    const key = c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, false); // like Java readRaw: ':' is text
    const row: Record<string, unknown> = {};
    c.expansion = 0;
    parseFields(c, fields, row, [true], false);
    yield [key, row];
  }
}


/**
 * Reads a JDogo table ('@' header) from text that arrives in pieces, such as a model's streamed answer or
 * a network response. Call feed() with each piece: it returns the rows completed so far. Call end() once
 * at the end. Rows are read with the same rules as decode(), so decode(wholeText) gives the same rows.
 */
/** Further limits of a stream reader. */
export interface StreamReaderOptions {
  /** Characters one row may copy from constants, dictionaries, prefixes, suffixes and '^' (spec 2.3.2 rule 8.2). */
  maxExpansion?: number;
}

/**
 * Reads a JDogo table row by row from text chunks, holding one row at a time. By default it reads any number of
 * rows and holds each list in a row to 100,000 items; maxCollection bounds both the rows and the items of one list.
 */
export class DocStreamReader {
  private buffer = "";
  private fields: Field[] | null = null;
  private count = 0;
  private maxRows: number;
  private maxExpansion: number;

  private maxCollection: number;

  constructor(private maxDepth: number = 64, maxCollection?: number, options: StreamReaderOptions = {}) {
    this.maxRows = maxCollection ?? Infinity; // no bound unless given: memory stays flat however long the stream is
    this.maxCollection = maxCollection ?? 100_000;
    this.maxExpansion = options.maxExpansion ?? DEFAULT_MAX_EXPANSION;
  }

  feed(chunk: string): Record<string, unknown>[] {
    const text = this.buffer + chunk;
    const rows: Record<string, unknown>[] = [];
    let from = 0, nl: number;
    while ((nl = text.indexOf("\n", from)) !== -1) {
      const row = this.line(text.slice(from, nl));
      if (row) rows.push(row);
      from = nl + 1;
    }
    this.buffer = text.slice(from);
    return rows;
  }

  end(): Record<string, unknown>[] {
    const rest = this.buffer;
    this.buffer = "";
    const row = this.line(rest);
    if (!row && !this.fields) throw new DecodeError("Invalid JDogo document: no '@' table header");
    return row ? [row] : [];
  }

  static async *decodeStream(
    source: AsyncIterable<string>,
    maxDepth = 64,
    maxCollection?: number,
    options: StreamReaderOptions = {}
  ): AsyncGenerator<Record<string, unknown>> {
    const reader = new DocStreamReader(maxDepth, maxCollection, options);
    for await (const chunk of source) yield* reader.feed(chunk);
    yield* reader.end();
  }

  private line(raw: string): Record<string, unknown> | null {
    // Only the line ending is removed: spaces at either end are part of keys and values.
    let line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!this.fields && line.charCodeAt(0) === 0xfeff) line = line.slice(1); // byte-order mark before the header
    if (!line || (!this.fields && /^[ \t]*$/.test(line))) return null; // encoders never write a blank row, so this is padding
    if (!this.fields) {
      if (line[0] !== "@") throw new DecodeError(`Invalid JDogo header: ${line.slice(0, 80)}`);
      if (/^@(=|\{\}|\[\]|:)/.test(line)) {
        throw new DecodeError("DocStreamReader reads tables ('@' headers) only; use decode() for this document");
      }
      const c = new Cursor(line, this.maxDepth, this.maxCollection);
      c.p = 1;
      const fields = parseSpecs(c);
      if (!c.eof()) throw c.err("unexpected text after the header");
      for (const f of fields) { f.prev = undefined; f.prevVal = undefined; f.prevSize = 0; }
      this.fields = fields;
      return null;
    }
    if (++this.count > this.maxRows) throw new LimitError(`Maximum collection size exceeded: ${this.maxRows} rows`);
    const c = new Cursor(line, this.maxDepth, this.maxCollection, this.maxExpansion); // the limit applies per row
    const row: Record<string, unknown> = {};
    parseFields(c, this.fields, row, [false], false);
    if (!c.eof()) throw c.err("unexpected trailing data in row");
    return row;
  }
}

/**
 * Writes a JDogo table one row at a time. Each call returns the text to send (the header comes with the
 * first row). Cells use the same rules as encode(), so every JDogo reader reads the rows back exactly.
 */
export class DocStreamWriter {
  private names: string[] | null = null;
  private prev: unknown[] = [];
  rowCount = 0;

  header(names: string[]): string {
    if (this.names) throw new Error("Header has already been written");
    if (names.length === 0) throw new Error("a table needs at least one column");
    if (new Set(names).size !== names.length) throw new Error("column names must be unique");
    this.names = [...names];
    this.prev = names.map(() => NO_VALUE);
    return "@" + names.map(writeKey).join(",");
  }

  row(row: Record<string, unknown>): string {
    let out = "";
    if (!this.names) out = this.header(Object.keys(row));
    const names = this.names as string[];
    const extra = Object.keys(row).filter((k) => !names.includes(k));
    if (extra.length) throw new Error(`row has keys that are not columns: ${extra.slice(0, 5).join(", ")}`);
    const cells = names.map((name, i) => {
      if (!Object.prototype.hasOwnProperty.call(row, name) || row[name] === undefined) return ""; // absent
      const v = row[name];
      const p = this.prev[i];
      if (p !== NO_VALUE && v !== null && Object.is(v, p) && isRepeatShorter(v)) return "^";
      this.prev[i] = v;
      return writeInline(v, false, false);
    });
    const line = cells.join(",");
    if (!line) throw new Error("a row with none of the columns cannot be written in a one-column table");
    this.rowCount++;
    return out + "\n" + line;
  }
}

const NO_VALUE = Symbol("no value yet");

/** A '{key=value}' object literal: 1.x writes '=' between key and value, 2.x writes ':'. */
const V1_OBJECT = /\{[^{}:"]*=/;

/** Whether text carries a marker only the 1.x format writes: a '@' header with '|'-separated rows,
 *  a {key=value} object, or the special headers '@', '@empty[]' and '@nulls[n]'. */
export function looksV1(text: string): boolean {
  const s = text.replace(/^[\ufeff \t\r\n]+/, "");
  if (!s.startsWith("@")) return false;
  const nl = s.indexOf("\n");
  const first = (nl < 0 ? s : s.slice(0, nl)).replace(/\r$/, "");
  const rest = nl < 0 ? "" : s.slice(nl + 1);
  if (first === "@" || first.startsWith("@empty[]") || first.startsWith("@nulls[")) return true;
  return rest.includes("|") || V1_OBJECT.test(rest);
}
