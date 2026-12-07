/**
 * JDogo key-preserving Legible encoder (what JDogo AUTO ships), ported from
 * com.jdogo.core.doc.DocCodec.encodeLegibleKeys so JavaScript callers send the same payload the
 * benchmarks measured.
 *
 * Output is byte-identical to Java for the same data, checked against conformance_encode_vectors.json.
 * JavaScript has one number type, so a whole number is always treated as an integer (Java writes
 * a parsed 5.0 as "5.0" in a few places, e.g. constant columns); the decoded value is the same.
 */

const ABSENT = Symbol("absent");
type Cell = unknown;

const ANY = 0, OBJ = 1, ARR = 2, CONST = 3, PREFIX = 5;

export const SPARSE_MIN_COLUMNS = 8;
export const SPARSE_MAX_FILL = 0.5;
/** A prompt table also uses '@:' rows when one of its columns is missing from this share of the rows (and the
 *  rows are not much longer): models count names reliably, but miscount empty cells between commas. */
export const PROMPT_MISSING_SHARE = 0.2;
export const PROMPT_HYBRID_MAX_GROWTH = 1.5;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const COLLAPSE_THRESHOLD = 0.5;
const COLLAPSE_SAMPLE_ROWS = 256;
const UNIFORM_SAMPLE_ROWS = 64;
const BOUNDARY_SEPARATORS = "_-:/.@#";

const UNSAFE_PLAIN = new Set<string>([...",[]{}\"\\;"]);
const UNSAFE_WRAP = new Set<string>([...UNSAFE_PLAIN, "(", ")"]);
const UNSAFE_KEY = new Set<string>([...",[]{}()\"\\;=:@?+^$"]);

const HYBRID_NAME = /^[A-Za-z_][A-Za-z0-9_.\-]*$/;
const NUMBER_TOKEN = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// ------------------------------------------------------------------ Java char semantics (one UTF-16 unit)

function isLetter(c: string): boolean {
  return LETTER.test(c);
}

function isDigit(c: string): boolean {
  return DIGIT.test(c);
}

function isWhitespace(c: string): boolean {
  const u = c.charCodeAt(0);
  if (u === 0x09 || u === 0x0a || u === 0x0b || u === 0x0c || u === 0x0d || (u >= 0x1c && u <= 0x1f)) return true;
  if (u === 0x00a0 || u === 0x2007 || u === 0x202f) return false;
  return /[\p{Zs}\p{Zl}\p{Zp}]/u.test(c);
}

function isInt(v: unknown): v is number {
  // Any safe integer is written with its digits, as Java and Python write an integer; JavaScript has no separate
  // integer type, so 1e15 read from JSON is an integer here too
  return typeof v === "number" && Number.isSafeInteger(v) && !Object.is(v, -0);
}

function jtype(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "bigint") return "int"; // an integer beyond the safe range, written with every digit (Java: BigInteger)
  if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
  if (typeof v === "string") return "str";
  if (Array.isArray(v)) return "list";
  if (typeof v === "object") return "map";
  return "other";
}

/** java.util.Objects.equals for parsed JSON values. */
function jeq(a: unknown, b: unknown): boolean {
  if (a === b) return typeof a !== "number" || !Object.is(a, -0) === !Object.is(b, -0);
  const ta = jtype(a);
  if (ta !== jtype(b)) return false;
  if (ta === "float") return Number.isNaN(a as number) && Number.isNaN(b as number);
  if (ta === "list") {
    const x = a as unknown[], y = b as unknown[];
    return x.length === y.length && x.every((e, i) => jeq(e, y[i]));
  }
  if (ta === "map") {
    const x = a as Obj, y = b as Obj;
    const kx = Object.keys(x);
    return kx.length === Object.keys(y).length && kx.every((k) => Object.prototype.hasOwnProperty.call(y, k) && jeq(x[k], y[k]));
  }
  return false;
}

/** Double.toString: plain decimal for 1e-3 <= |d| < 1e7, else d.dddE<exp>. */
function javaDoubleString(d: number): string {
  if (!Number.isFinite(d)) return "null"; // NaN and Infinity are not JSON numbers: null, as JSON.stringify writes
  if (d === 0) return Object.is(d, -0) ? "-0.0" : "0.0";
  const sign = d < 0 ? "-" : "";
  const a = Math.abs(d);
  const [m, e] = a.toExponential().split("e");
  const digits = m.replace(".", "").replace(/0+$/, "") || "0";
  const exp10 = parseInt(e, 10);
  if (a >= 1e-3 && a < 1e7) {
    const point = exp10 + 1;
    let s: string;
    if (point <= 0) s = "0." + "0".repeat(-point) + digits;
    else if (point >= digits.length) s = digits + "0".repeat(point - digits.length) + ".0";
    else s = digits.slice(0, point) + "." + digits.slice(point);
    return sign + s;
  }
  return sign + digits[0] + "." + (digits.slice(1) || "0") + "E" + exp10;
}

function quote(s: string): string {
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x22 || c === 0x5c) { esc = true; break; }
  }
  if (!esc) return "\"" + s + "\"";
  let out = "\"";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const c = s.charCodeAt(i);
    if (ch === "\"") out += "\\\"";
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (c < 0x20) out += "\\u00" + c.toString(16).padStart(2, "0");
    else out += ch;
  }
  return out + "\"";
}

function isAsciiDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

function looksNumeric(s: string): boolean {
  const n = s.length;
  if (n === 0) return false;
  const c0 = s[0];
  if (c0 !== "-" && c0 !== "." && !isAsciiDigit(c0)) return false;
  let i = c0 === "-" ? 1 : 0;
  const ds = i;
  while (i < n && isAsciiDigit(s[i])) i++;
  const intDigits = i - ds;
  let frac = 0;
  if (i < n && s[i] === ".") {
    i++;
    const fs = i;
    while (i < n && isAsciiDigit(s[i])) i++;
    frac = i - fs;
    if (frac === 0) return false;
  }
  if (intDigits === 0 && frac === 0) return false;
  if (i < n && (s[i] === "e" || s[i] === "E")) {
    i++;
    if (i < n && (s[i] === "+" || s[i] === "-")) i++;
    const es = i;
    while (i < n && isAsciiDigit(s[i])) i++;
    if (i === es) return false;
  }
  return i === n;
}

function unsafeChar(ch: string, inWrap: boolean): boolean {
  return ch.charCodeAt(0) < 0x20 || (inWrap ? UNSAFE_WRAP : UNSAFE_PLAIN).has(ch);
}

const edgeSpace = (s: string) => /^[ \t]|[ \t]$/.test(s);

function needsQuoteRaw(s: string, inWrap: boolean, prefix: boolean): boolean {
  if (s.length === 0 || edgeSpace(s)) return true;
  for (const ch of s) {
    if (unsafeChar(ch, inWrap) || (prefix && (ch === "+" || ch === "$" || ch === "^"))) return true;
  }
  return false;
}

function needsQuoteValue(s: string, inWrap: boolean, top: boolean): boolean {
  if (s.length === 0 || edgeSpace(s)) return true;
  if (top && (s[0] === "@" || s[0] === "\ufeff" || s.startsWith("!JDOGO/"))) return true; // spec 2.3 rule 7.3
  for (const ch of s) if (unsafeChar(ch, inWrap)) return true;
  if (s === "~" || s === "^" || s === "true" || s === "null" || s === "false") return true;
  return looksNumeric(s);
}

const writeString = (s: string, inWrap: boolean, top: boolean) => (needsQuoteValue(s, inWrap, top) ? quote(s) : s);
const writeRawString = (s: string, inWrap: boolean) => (needsQuoteRaw(s, inWrap, false) ? quote(s) : s);

function writeKey(k: string): string {
  if (k.length === 0 || edgeSpace(k)) return quote(k);
  for (const ch of k) if (ch.charCodeAt(0) < 0x20 || UNSAFE_KEY.has(ch)) return quote(k);
  return k;
}

/** DocEscaper.appendNumToken */
function numToken(n: number): string {
  if (Object.is(n, -0)) return "-0.0";
  if (isInt(n)) return String(n);
  if (!Number.isFinite(n)) return "null";
  const s = javaDoubleString(n);
  if (s.startsWith("0.")) return s.slice(1);
  if (s.startsWith("-0.")) return "-" + s.slice(2);
  return s;
}

function intString(n: number): string {
  return String(n);
}

function writeInline(v: unknown, inWrap: boolean, top: boolean): string {
  if (v === null || v === undefined) return "~";
  if (typeof v === "string") return writeString(v, inWrap, top);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") return isInt(v) ? intString(v) : javaDoubleString(v);
  if (Array.isArray(v)) return "[" + v.map((e) => writeInline(e, inWrap, false)).join(",") + "]";
  if (isObj(v)) return "{" + Object.entries(v).map(([k, e]) => writeKey(k) + ":" + writeInline(e, inWrap, false)).join(",") + "}";
  throw new TypeError("Unsupported value: " + typeof v);
}

// ------------------------------------------------------------------ field model

interface Field {
  name: string;
  kind: number;
  sub?: Field[];
  wrapped: boolean;
  constVal?: unknown;
  prefix: string | null;
  suffix: string | null;
  trimIntegral: boolean;
}

interface Opts {
  nest: boolean;
  question?: string | null;
  sawNested: boolean;
  /** No prefix or suffix is taken out of any column (encodeLegibleVerbatim). */
  verbatim?: boolean;
}

const newField = (name: string): Field => ({ name, kind: ANY, wrapped: false, prefix: null, suffix: null, trimIntegral: false });

function cellCount(fields: Field[]): number {
  let c = 0;
  for (const f of fields) {
    if (f.kind === CONST) continue;
    c += f.kind === OBJ && !f.wrapped ? cellCount(f.sub!) : 1;
  }
  return c;
}

const has = (m: Obj, k: string) => Object.prototype.hasOwnProperty.call(m, k);
const getOrNull = (m: Obj, k: string) => (has(m, k) ? m[k] : null);

// ------------------------------------------------------------------ shape inference

function unionKeyShape(maps: Obj[]): [string[], boolean] | null {
  if (maps.length === 0) return [[], true];
  const u = Object.keys(maps[0]);
  if (maps.every((m) => Object.keys(m).length === u.length)) {
    if (maps.every((m) => { const k = Object.keys(m); return k.every((x, i) => x === u[i]); })) return [u, true];
  }
  const firstSeen = new Map<string, number>();
  const succ = new Map<string, Set<string>>();
  const indeg = new Map<string, number>();
  for (const m of maps) {
    let prev: string | null = null;
    for (const k of Object.keys(m)) {
      if (!firstSeen.has(k)) { firstSeen.set(k, firstSeen.size); indeg.set(k, 0); }
      if (prev !== null) {
        let s = succ.get(prev);
        if (!s) { s = new Set(); succ.set(prev, s); }
        if (!s.has(k)) { s.add(k); indeg.set(k, indeg.get(k)! + 1); }
      }
      prev = k;
    }
  }
  const ready: string[] = [...indeg.entries()].filter(([, d]) => d === 0).map(([k]) => k);
  const out: string[] = [];
  while (ready.length) {
    let bi = 0;
    for (let i = 1; i < ready.length; i++) if (firstSeen.get(ready[i])! < firstSeen.get(ready[bi])!) bi = i;
    const k = ready.splice(bi, 1)[0];
    out.push(k);
    for (const nx of succ.get(k) ?? []) {
      const d = indeg.get(nx)! - 1;
      indeg.set(nx, d);
      if (d === 0) ready.push(nx);
    }
  }
  return out.length === firstSeen.size ? [out, false] : null;
}

function buildFields(maps: Obj[], o: Opts): Field[] | null {
  const shape = unionKeyShape(maps);
  return shape ? buildFieldsShape(maps, o, shape) : null;
}

function buildFieldsShape(maps: Obj[], o: Opts, shape: [string[], boolean]): Field[] | null {
  const [keys, uniform] = shape;
  if (keys.length === 0) return null;
  const n = maps.length;
  const sample = uniform && n > UNIFORM_SAMPLE_ROWS ? UNIFORM_SAMPLE_ROWS : n;
  const rows = uniform ? maps.slice(0, sample) : maps;
  const out: Field[] = [];
  keys.forEach((k, i) => {
    const col = rows.map((m) => (has(m, k) ? m[k] : ABSENT));
    const f = buildField(k, col, o, i === 0);
    if (f.kind === CONST && sample < n) {
      for (let r = sample; r < n; r++) {
        if (!jeq(f.constVal, getOrNull(maps[r], k))) { f.kind = ANY; f.constVal = undefined; break; }
      }
    } else if (f.kind === PREFIX && sample < n) {
      for (let r = sample; r < n; r++) {
        const v = getOrNull(maps[r], k);
        if (typeof v !== "string" || (f.prefix !== null && !v.startsWith(f.prefix)) || (f.suffix !== null && !v.endsWith(f.suffix))) {
          f.kind = ANY; f.prefix = null; f.suffix = null; break;
        }
      }
    }
    out.push(f);
  });
  applyCollapseGuard(out, keys, maps);
  return out;
}

function buildField(name: string, vals: Cell[], o: Opts, isFirst: boolean): Field {
  let hasAbsent = false, hasNull = false, complex = false, seen = false;
  for (const v of vals) {
    if (v === ABSENT) hasAbsent = true;
    else if (v === null || v === undefined) hasNull = true;
    else if (!seen) { seen = true; complex = typeof v === "object"; }
  }
  if (!complex && o.nest) {
    const f = newField(name);
    if (!hasAbsent && vals.length >= 2) optimizeLeaf(f, vals, o, isFirst);
    return f;
  }
  const present = vals.filter((v) => v !== ABSENT);
  const nonNull = present.filter((v) => v !== null && v !== undefined);
  if (o.nest && nonNull.length) {
    if (nonNull.every(isObj)) {
      const sub = buildFields(nonNull as Obj[], o);
      if (sub && sub.length) {
        const f = newField(name);
        f.kind = OBJ; f.sub = sub; f.wrapped = hasAbsent || hasNull;
        o.sawNested = true;
        return f;
      }
    } else if (nonNull.every(Array.isArray)) {
      const elems: Obj[] = [];
      let nullElem = false, bad = false;
      outer: for (const v of nonNull as unknown[][]) {
        for (const e of v) {
          if (e === null || e === undefined) nullElem = true;
          else if (isObj(e)) elems.push(e);
          else { bad = true; break outer; }
        }
      }
      if (!bad && elems.length) {
        const sub = buildFields(elems, o);
        if (sub && sub.length) {
          const f = newField(name);
          f.kind = ARR; f.sub = sub; f.wrapped = nullElem || cellCount(sub) <= 1;
          o.sawNested = true;
          return f;
        }
      }
    }
  }
  const f = newField(name);
  if (!hasAbsent && present.length >= 2) optimizeLeaf(f, present, o, isFirst);
  return f;
}

// ------------------------------------------------------------------ leaf optimisation

function snapPrefix(vals: string[]): string {
  if (vals.length === 0) return "";
  let lcp = vals[0];
  for (let i = 1; i < vals.length; i++) {
    const s = vals[i];
    let k = 0;
    const m = Math.min(lcp.length, s.length);
    while (k < m && lcp.charCodeAt(k) === s.charCodeAt(k)) k++;
    if (k === 0) return "";
    if (k < lcp.length) lcp = lcp.slice(0, k);
  }
  let best = 0;
  for (let i = 0; i < lcp.length; i++) {
    const c = lcp[i];
    if (BOUNDARY_SEPARATORS.includes(c)) best = i + 1;
    else if (isLetter(c) && vals.every((s) => s.length > i + 1 && isDigit(s[i + 1]))) best = i + 1;
  }
  if (best > 0) { const u = lcp.charCodeAt(best - 1); if (u >= 0xd800 && u <= 0xdbff) best--; }
  return lcp.slice(0, best);
}

function snapSuffix(vals: string[], pfxLen: number): string {
  if (vals.length === 0 || vals[0].length <= pfxLen) return "";
  const s0 = vals[0].slice(pfxLen);
  let maxK = s0.length;
  for (let i = 1; i < vals.length; i++) {
    if (vals[i].length <= pfxLen) return "";
    const cur = vals[i].slice(pfxLen);
    let k = 0;
    const m = Math.min(maxK, cur.length);
    while (k < m && s0.charCodeAt(s0.length - 1 - k) === cur.charCodeAt(cur.length - 1 - k)) k++;
    maxK = k;
    if (maxK === 0) return "";
  }
  const common = s0.slice(s0.length - maxK);
  for (let i = 0; i < common.length; i++) if (BOUNDARY_SEPARATORS.includes(common[i])) return common.slice(i);
  return "";
}

function isIdentifierColumn(name: string, vals: Cell[], isFirst: boolean): boolean {
  const lower = name.toLowerCase();
  if (["id", "key", "uuid", "ref", "sku"].includes(lower) || ["_id", "_key", "_uuid", "_ref"].some((x) => lower.endsWith(x))) return true;
  if (isFirst && vals.length) {
    const seen = new Set<string>();
    for (const v of vals) {
      if (v === null || v === undefined) return false;
      const key = jtype(v) + ":" + String(v);
      if (seen.has(key)) return false;
      seen.add(key);
    }
    return true;
  }
  return false;
}

function letterOrDigitUnit(c: string | undefined): boolean {
  return c !== undefined && (isLetter(c) || isDigit(c));
}

function quotedByQuestion(vals: string[], question?: string | null): boolean {
  if (!question) return false;
  const seen = new Set<string>();
  for (const s of vals) {
    if (s.length < 2 || seen.has(s)) continue;
    seen.add(s);
    let from = 0;
    for (;;) {
      const at = question.indexOf(s, from);
      if (at < 0) break;
      const end = at + s.length;
      const leftOk = at === 0 || !letterOrDigitUnit(question[at - 1]);
      const rightOk = end === question.length || !letterOrDigitUnit(question[end]);
      if (leftOk && rightOk) return true;
      from = at + 1;
    }
    if (seen.size > 2000) break;
  }
  return false;
}

function isBareNumber(s: string): boolean {
  if (!s) return false;
  let digit = false;
  for (const c of s) {
    if (c >= "0" && c <= "9") digit = true;
    else if (c !== "." && c !== "-" && c !== "+") return false;
  }
  return digit;
}

const inner = (s: string, pfx: string, sfx: string) => s.slice(pfx.length, s.length - sfx.length);

function strippingLeavesBareNumbers(vals: string[], pfx: string, sfx: string): boolean {
  let nonNull = 0, numeric = 0;
  for (const s of vals) {
    nonNull++;
    if (s.length < pfx.length + sfx.length) continue;
    if (isBareNumber(inner(s, pfx, sfx))) numeric++;
  }
  return nonNull > 0 && numeric * 2 >= nonNull;
}

function tokEst(s: string | null | undefined): number {
  if (!s) return 0;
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
    } else if (isWhitespace(c)) {
      j++;
    } else {
      j++;
      tokens++;
    }
    i = j;
  }
  return Math.max(1, tokens);
}

function tokEstStr(s: string): number {
  if (!s) return 1;
  return tokEst(s) + (needsQuoteRaw(s, false, false) ? 2 : 0);
}

const rawPrefix = (p: string) => (needsQuoteRaw(p, false, true) ? quote(p) : p);

function optimizeLeaf(f: Field, vals: Cell[], o: Opts, isFirst: boolean): void {
  f.trimIntegral = true;
  const first = vals[0];
  if (vals.every((v) => jeq(first, v))) { f.kind = CONST; f.constVal = first; return; }
  if (!vals.every((v) => typeof v === "string")) return;
  const strs = vals as string[];
  const n = strs.length;
  // Dates and timestamps stay whole: a model compares them with the times a question names.
  const ident = !!o.verbatim || isIdentifierColumn(f.name, vals, isFirst) || quotedByQuestion(strs, o.question)
    || strs.every((x) => ISO_DATE_TIME.test(x));
  let pfx = ident ? "" : snapPrefix(strs);
  let sfx = ident ? "" : snapSuffix(strs, pfx.length);
  if ((pfx || sfx) && strippingLeavesBareNumbers(strs, pfx, sfx)) {
    if (sfx && !strippingLeavesBareNumbers(strs, "", sfx)) pfx = "";
    else if (pfx && sfx && !strippingLeavesBareNumbers(strs, pfx, "")) sfx = "";
    else { pfx = ""; sfx = ""; }
  }
  if (ident || n < 3 || (pfx.length < 2 && sfx.length < 2)) return;
  const best = strs.reduce((a, s) => a + tokEstStr(s), 0) * 0.95;
  let pc = 0;
  if (pfx) pc += tokEst(rawPrefix(pfx)) + 1;
  if (sfx) pc += tokEst(rawPrefix(sfx)) + 1;
  for (const s of strs) pc += tokEstStr(inner(s, pfx, sfx));
  if (pc < best) { f.kind = PREFIX; f.prefix = pfx || null; f.suffix = sfx || null; }
}

// ------------------------------------------------------------------ collapse guard

function stripAffix(s: string | null, pfx: string | null, sfx: string | null): string | null {
  if (s === null) return null;
  const start = pfx !== null ? pfx.length : 0;
  const end = sfx !== null ? s.length - sfx.length : s.length;
  return start > end ? null : s.slice(start, end);
}

export function scalarText(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") return isInt(v) ? intString(v) : javaDoubleString(v);
  return null;
}

function applyCollapseGuard(fields: Field[], keys: string[], maps: Obj[]): void {
  const nRows = Math.min(maps.length, COLLAPSE_SAMPLE_ROWS);
  if (nRows < 2 || fields.length < 2) return;
  const raw = keys.map((k) => maps.slice(0, nRows).map((m) => scalarText(getOrNull(m, k))));
  fields.forEach((f, k) => {
    if (f.kind !== PREFIX) return;
    const pfx = f.prefix, sfx = f.suffix;
    const cands: [string | null, string | null][] = [[pfx, sfx]];
    if (pfx && sfx) cands.push([null, sfx], [pfx, null]);
    for (const [cp, cs] of cands) {
      if (!collides(k, cp, cs, fields, raw, nRows)) { f.prefix = cp; f.suffix = cs; return; }
    }
    f.kind = ANY; f.prefix = null; f.suffix = null;
  });
}

function collides(k: number, pfx: string | null, sfx: string | null, fields: Field[], raw: (string | null)[][], nRows: number): boolean {
  const limit = Math.ceil(nRows * COLLAPSE_THRESHOLD);
  for (let j = 0; j < fields.length; j++) {
    const g = fields[j];
    if (j === k || (g.kind !== ANY && g.kind !== PREFIX)) continue;
    let hits = 0;
    for (let r = 0; r < nRows; r++) {
      const mine = stripAffix(raw[k][r], pfx, sfx);
      const theirs = g.kind === PREFIX ? stripAffix(raw[j][r], g.prefix, g.suffix) : raw[j][r];
      if (mine !== null && mine === theirs && ++hits >= limit) return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------ writers

function writeSpecs(fields: Field[]): string {
  return fields.map((f) => {
    let s = writeKey(f.name);
    if (f.kind === OBJ) s += (f.wrapped ? "?" : "") + "{" + writeSpecs(f.sub!) + "}";
    else if (f.kind === ARR) s += "[]" + (f.wrapped ? "?" : "") + "{" + writeSpecs(f.sub!) + "}";
    else if (f.kind === CONST) s += "=" + writeInline(f.constVal, false, false);
    else if (f.kind === PREFIX) {
      if (f.prefix) s += "^" + rawPrefix(f.prefix);
      if (f.suffix) s += "$" + rawPrefix(f.suffix);
    }
    return s;
  }).join(",");
}

function writeLeaf(f: Field, v: unknown, inWrap: boolean): string {
  if (f.kind === PREFIX) {
    if (v === null || v === undefined) return "~";
    const s = v as string;
    const start = f.prefix ? f.prefix.length : 0;
    const end = f.suffix ? s.length - f.suffix.length : s.length;
    if (start > end || start > s.length || end < 0) return writeRawString(s, inWrap);
    const mid = s.slice(start, end);
    // A bare leading '~' or '^' reads as null or ditto (spec 2.3 rule 7.2).
    if (mid[0] === "~" || mid[0] === "^") return quote(mid);
    return writeRawString(mid, inWrap);
  }
  return writeInline(v, inWrap, false);
}

function writeFields(out: string[], fields: Field[], m: Obj, started: boolean, inWrap: boolean): boolean {
  for (const f of fields) {
    if (f.kind === CONST) continue;
    const v = has(m, f.name) ? m[f.name] : ABSENT;
    if (f.kind === OBJ && !f.wrapped) {
      started = writeFields(out, f.sub!, v as Obj, started, inWrap);
      continue;
    }
    if (started) out.push(",");
    started = true;
    if (v === ABSENT) continue;
    if ((f.kind === OBJ || f.kind === ARR) && (v === null || v === undefined)) { out.push("~"); continue; }
    if (f.kind === OBJ) {
      out.push("(");
      writeFields(out, f.sub!, v as Obj, false, true);
      out.push(")");
    } else if (f.kind === ARR) {
      out.push("[");
      (v as unknown[]).forEach((e, i) => {
        if (i > 0) out.push(";");
        if (f.wrapped) {
          if (e === null || e === undefined) { out.push("~"); return; }
          out.push("(");
          writeFields(out, f.sub!, e as Obj, false, true);
          out.push(")");
        } else {
          writeFields(out, f.sub!, e as Obj, false, inWrap);
        }
      });
      out.push("]");
    } else {
      out.push(writeLeaf(f, v, inWrap));
    }
  }
  return started;
}

function table(lead: string, fields: Field[], rows: Obj[], keys: string[] | null, uniform: boolean): string | null {
  const out: string[] = [lead, writeSpecs(fields)];
  const flat = fields.every((f) => f.kind !== OBJ && f.kind !== ARR);
  if (flat && keys === null && uniform) {
    const live = fields.filter((f) => f.kind !== CONST);
    for (const m of rows) out.push("\n", live.map((f) => writeLeaf(f, m[f.name], false)).join(","));
    return out.join("");
  }
  for (let r = 0; r < rows.length; r++) {
    out.push("\n");
    const mark = out.length;
    let started = false;
    if (keys !== null) { out.push(writeRawString(keys[r], false)); started = true; }
    writeFields(out, fields, rows[r], started, false);
    if (out.slice(mark).every((x) => !x)) return null;
  }
  return out.join("");
}

function matrix(rows: unknown[][]): string | null {
  for (const r of rows) if (!r.length || r.some((x) => typeof x === "object" && x !== null)) return null;
  return "@[]" + rows.map((r) => "\n" + r.map((x) => writeInline(x, false, false)).join(",")).join("");
}

function encodeWith(v: unknown, o: Opts): string | null {
  if (Array.isArray(v)) {
    if (!v.length) return null;
    if (v.every(isObj)) {
      const shape = unionKeyShape(v as Obj[]);
      if (!shape || !shape[0].length) return null;
      const fields = buildFieldsShape(v as Obj[], o, shape);
      if (!fields || cellCount(fields) === 0) return null;
      return table("@", fields, v as Obj[], null, shape[1]);
    }
    if (v.length >= 2 && v.every(Array.isArray)) return matrix(v as unknown[][]);
    return null;
  }
  if (isObj(v)) {
    const entries = Object.entries(v);
    if (!entries.length) return null;
    if (entries.length >= 2 && entries.every(([, e]) => isObj(e))) {
      const maps = entries.map(([, e]) => e as Obj);
      const shape = unionKeyShape(maps);
      if (shape && shape[0].length) {
        const fields = buildFieldsShape(maps, o, shape);
        if (fields && cellCount(fields) > 0) return table("@{}", fields, maps, entries.map(([k]) => k), shape[1]);
      }
    }
    const one = [v];
    const shape = unionKeyShape(one);
    if (!shape || !shape[0].length) return null;
    const fields = buildFieldsShape(one, o, shape);
    if (!fields || cellCount(fields) === 0) return null;
    return table("@=", fields, one, null, shape[1]);
  }
  return null;
}

// ------------------------------------------------------------------ hybrid rows

const isHybridScalar = (v: unknown) => v === null || v === undefined || ["string", "number", "bigint", "boolean"].includes(typeof v);

function writeHybridScalar(v: unknown): string {
  if (v === null || v === undefined) return "~";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") {
    // Record lines keep a fraction's leading zero (spec 2.3 rule 7.4): every record reader takes 0.5 as a number.
    const t = numToken(v);
    return t.startsWith(".") ? "0" + t : t.startsWith("-.") ? "-0" + t.slice(1) : t;
  }
  const s = v as string;
  let bare = s !== "" && s !== "~" && s !== "true" && s !== "false" && !NUMBER_TOKEN.test(s) && s[0] !== "{" && s[0] !== "[";
  for (let i = 0; bare && i < s.length; i++) {
    const c = s[i];
    if (c <= " " || c === "," || c === "=" || c === "\"" || c === "\\") bare = false;
  }
  return bare ? s : quote(s);
}

/** True for a list of objects whose union of keys is wide (>= 8) and mostly (> 50%) absent per row. */
export function isWideSparse(rows: unknown[]): boolean {
  if (rows.length < 2 || !rows.every(isObj)) return false;
  const keys = new Set<string>();
  let present = 0;
  for (const r of rows as Obj[]) {
    const ks = Object.keys(r);
    ks.forEach((k) => keys.add(k));
    present += ks.length;
  }
  if (keys.size < SPARSE_MIN_COLUMNS) return false;
  return present < SPARSE_MAX_FILL * keys.size * rows.length;
}

/** '@:' + leading columns every row has, then one row per line: those as CSV, the rest as name=value. */
/** True for 5+ objects where some field is missing from at least PROMPT_MISSING_SHARE of the rows. */
export function hasMissingColumn(rows: unknown[]): boolean {
  if (rows.length < 5 || !rows.every(isObj)) return false;
  const counts = new Map<string, number>();
  for (const r of rows as Obj[]) for (const k of Object.keys(r)) counts.set(k, (counts.get(k) ?? 0) + 1);
  if (counts.size < 3) return false;
  for (const c of counts.values()) if (rows.length - c >= PROMPT_MISSING_SHARE * rows.length) return true;
  return false;
}

export function encodeHybrid(rows: Obj[]): string | null {
  let dense: string[] | null = null;
  for (const m of rows) {
    const prefix: string[] = [];
    for (const [k, val] of Object.entries(m)) {
      if (!HYBRID_NAME.test(k)) return null;
      if (dense !== null && prefix.length >= dense.length) continue;
      if (dense !== null && dense[prefix.length] !== k) break;
      if (!isHybridScalar(val)) break;
      prefix.push(k);
    }
    if (dense === null) dense = prefix;
    else if (prefix.length < dense.length) dense = dense.slice(0, prefix.length);
  }
  const d = dense ?? [];
  if (!d.length && rows.some((m) => Object.keys(m).length === 0)) return null;
  for (const m of rows) for (const k of Object.keys(m)) if (!HYBRID_NAME.test(k)) return null;
  const out: string[] = ["@:", d.join(",")];
  for (const m of rows) {
    out.push("\n");
    let i = 0, first = true;
    for (const [k, val] of Object.entries(m)) {
      if (i < d.length) {
        if (i > 0) out.push(",");
        out.push(writeHybridScalar(val));
        i++;
        first = false;
        continue;
      }
      if (!first) out.push(" ");
      first = false;
      out.push(k + "=", isHybridScalar(val) ? writeHybridScalar(val) : writeInline(val, false, false));
    }
  }
  return out.join("");
}

// ------------------------------------------------------------------ public API

function encode(v: unknown, question: string | null | undefined, denseSparse: boolean, verbatim = false): string {
  const nested: Opts = { nest: true, question, sawNested: false, verbatim };
  let res = encodeWith(v, nested);
  if (res === null || nested.sawNested) {
    const flat = encodeWith(v, { nest: false, question, sawNested: false, verbatim });
    if (flat !== null && (res === null || flat.length <= res.length)) res = flat;
  }
  if (Array.isArray(v) && v.length >= 2 && v.every(isObj)
      && (res === null || (!denseSparse && res[0] === "@" && isWideSparse(v)))) {
    const hybrid = encodeHybrid(v as Obj[]);
    if (hybrid !== null) return hybrid;
  }
  if (!denseSparse && res !== null && res[0] === "@" && !res.startsWith("@:") && Array.isArray(v) && hasMissingColumn(v)) {
    const hybrid = encodeHybrid(v as Obj[]);
    if (hybrid !== null && hybrid.length <= PROMPT_HYBRID_MAX_GROWTH * res.length) return hybrid;
  }
  return res ?? writeInline(v, false, true);
}

/** Key-preserving Legible JDogo (Java DocCodec.encodeLegibleKeys). Columns the question quotes stay verbatim. */
export function encodeLegibleKeys(v: unknown, question?: string | null): string {
  return encode(v, question, false);
}

/**
 * Readable JDogo with every value written in full (Java DocCodec.encodeLegibleVerbatim): no column has a prefix or
 * suffix taken out. Live agent runs showed models dropping such prefixes even when the instruction explains them;
 * the MCP proxy writes this form (spec 2.4 rule 3.3). Keys once per table and constant columns stay.
 */
export function encodeLegibleVerbatim(v: unknown): string {
  return encode(v, null, false, true);
}

/** Like encodeLegibleKeys, but wide sparse rows stay one CSV table instead of '@:' hybrid rows. */
export function encodeLegibleKeysDense(v: unknown, question?: string | null): string {
  return encode(v, question, true);
}

const CONCISE = "JDogo: '@' header (^P prefix, $S suffix), rows newline-separated, '~' null.";
const DICT = "JDogo: '@' header (dictionary '@v1;v2' indexed 0,1..), rows newline-separated, '~' null.";

/** Plain-language instruction naming only the header features the payload uses (Java JDogoAI.instructionFor). */
export function instructionFor(payload: string): string {
  if (!payload || payload[0] !== "@") return CONCISE;
  if (payload.startsWith("@:")) {
    const nl0 = payload.indexOf("\n");
    const cols = nl0 < 0 ? payload.slice(2) : payload.slice(2, nl0);
    const rows = payload.split("\n").length - 1;
    const lead = cols ? "Each row starts with " + cols.split(",").join(", ") + " (comma-separated), then lists" : "Each row lists";
    return "Data has " + countText(rows) + ", one per line after the '@:' header line. " + lead
      + " only the other fields it has, as name=value separated by spaces; a field not listed is missing from that row."
      + (payload.includes("=~") || payload.includes(",~") ? " '~' is null." : "");
  }
  const nl = payload.indexOf("\n");
  let header = nl < 0 ? payload.slice(1) : payload.slice(1, nl);
  const body = nl < 0 ? "" : payload.slice(nl + 1);
  if (header.includes(";") || header.includes("+")) return header.includes(";") ? DICT : CONCISE;
  const keyed = header.startsWith("{}");
  if (keyed) header = header.slice(2);
  let specs: Spec[];
  try {
    specs = parseHeader(header);
  } catch {
    return CONCISE;
  }
  const nulls = body.startsWith("~,") || body.includes(",~,") || body.includes(",~\n") || body.includes("\n~,") || body.endsWith(",~");
  const lines = body.split("\n");
  const rows = lines.filter((l) => l).length;
  const empty = lines.some((l) => l.startsWith(",") || l.endsWith(",") || l.includes(",,"));
  const cells: string[] = [], notes: string[] = [];
  const nested = describe(specs, cells, notes);
  const rowsText = countText(rows);
  let s: string;
  if (nested) {
    s = "Data is a table of " + rowsText + ", one per line after the '@' header line. Each row's cells, in order: "
      + (keyed ? "key, " : "") + cells.join(", ") + ".";
  } else {
    s = "Data is a CSV table of " + rowsText + ": the first line (after '@') names the columns, then one row per line.";
    if (keyed) s += " '@{}': each row starts with its key name.";
  }
  for (const n of notes) s += " " + n;
  if (nulls) s += " '~' is null.";
  if (empty) s += " An empty cell means the row does not have that field.";
  return s;
}

// "all N rows (the complete result...)": told only "N rows", a model that cannot count the lines by eye takes the
// table for a summary or a cut-off page and fetches again (Qwen3.8 Flash, 5 of 5 fetch runs, FAILURES.md).
function countText(rows: number): string {
  return rows < 2 ? rows + (rows === 1 ? " row" : " rows") : "all " + rows + " rows (the complete result; nothing was left out)";
}

const CONST_NOTE = "'col=V' means every row has value V; that column is not repeated in the rows.";

interface Spec {
  raw: string;
  name: string;
  prefix: string | null;
  suffix: string | null;
  constValue: string | null;
  kind: number;
  wrapped: boolean;
  sub: Spec[];
}

function formatCellName(name: string): string {
  return name.includes(",") ? "\"" + name + "\"" : name;
}

// Columns of a flattened object are named by their path (head.ref, base.ref), and each list or wrapped object is
// described before the lists inside it: bare names made "ref, sha, ref, sha" ambiguous, and inner-first notes
// described a nested list before its parent. `rel` is the path inside the current row or list entry (cell names),
// `abs` the path from the row (note names).
function describe(specs: Spec[], cells: string[], notes: string[], rel = "", abs = ""): boolean {
  let nested = false;
  for (const s of specs) {
    if (s.constValue !== null) {
      if (!notes.includes(CONST_NOTE)) notes.push(CONST_NOTE);
      continue;
    }
    if (s.kind === 1 && !s.wrapped) {
      nested = true;
      describe(s.sub, cells, notes, rel + s.name + ".", abs + s.name + ".");
      continue;
    }
    const path = abs + s.name;
    cells.push(formatCellName(rel + s.name));
    if (s.kind === 1 || s.kind === 2) {
      nested = true;
      const sub: string[] = [], inner: string[] = [];
      describe(s.sub, sub, inner, "", path + ".");
      notes.push(s.kind === 1 ? path + " is written as (" + sub.join(",") + "), left empty when missing."
        : path + " is a list in [ ] with one entry per ';'; each entry is " + (s.wrapped ? "(" + sub.join(",") + ") or ~" : sub.join(",")) + ".");
      for (const n of inner) if (n !== CONST_NOTE || !notes.includes(n)) notes.push(n);
    } else if (s.prefix !== null || s.suffix !== null) {
      // Describe the column, not a task: told to "add" text, some models narrate doing it instead of answering.
      const what = s.prefix !== null && s.suffix !== null ? "starts with '" + s.prefix + "' and ends with '" + s.suffix + "'"
        : s.prefix !== null ? "starts with '" + s.prefix + "'" : "ends with '" + s.suffix + "'";
      notes.push("In column " + path + " (header '" + s.raw + "'), every value " + what + "; the rows leave that part out.");
    }
  }
  return nested;
}

function scanHeaderValue(h: string, p: number, stops: string): number {
  let depth = 0;
  while (p < h.length) {
    const c = h[p];
    if (c === "\"") {
      p++;
      while (p < h.length && h[p] !== "\"") { if (h[p] === "\\") p++; p++; }
      p++;
      continue;
    }
    if (c === "[" || c === "{" || c === "(") {
      if (depth === 0 && stops.includes(c)) return p;
      depth++;
    } else if (c === "]" || c === "}" || c === ")") {
      if (depth === 0) return p;
      depth--;
    } else if (depth === 0 && stops.includes(c)) {
      return p;
    }
    p++;
  }
  return p;
}

function unquoteHeader(s: string): string {
  if (s.length >= 2 && s[0] === "\"" && s[s.length - 1] === "\"") return s.slice(1, -1).split("\\\"").join("\"").split("\\\\").join("\\");
  return s;
}

function parseHeader(h: string): Spec[] {
  const p = { v: 0 };
  const out = parseSpecs(h, p, false);
  if (p.v !== h.length) throw new Error("unbalanced header");
  return out;
}

function parseSpecs(h: string, p: { v: number }, inner: boolean): Spec[] {
  const out: Spec[] = [];
  while (p.v < h.length) {
    const s: Spec = { raw: "", name: "", prefix: null, suffix: null, constValue: null, kind: 0, wrapped: false, sub: [] };
    const start = p.v;
    let e = scanHeaderValue(h, p.v, "{[?^$=,");
    s.name = unquoteHeader(h.slice(p.v, e));
    p.v = e;
    if (p.v < h.length && (h[p.v] === "{" || h.startsWith("?{", p.v))) {
      s.kind = 1;
      s.wrapped = h[p.v] === "?";
      p.v += s.wrapped ? 2 : 1;
      s.sub = parseSpecs(h, p, true);
    } else if (h.startsWith("[]", p.v)) {
      s.kind = 2;
      p.v += 2;
      if (p.v < h.length && h[p.v] === "?") { s.wrapped = true; p.v++; }
      if (p.v >= h.length || h[p.v] !== "{") throw new Error("list spec without fields");
      p.v++;
      s.sub = parseSpecs(h, p, true);
    } else {
      if (p.v < h.length && h[p.v] === "=") {
        e = scanHeaderValue(h, p.v + 1, ",");
        s.constValue = unquoteHeader(h.slice(p.v + 1, e));
        p.v = e;
      }
      if (p.v < h.length && h[p.v] === "^") {
        e = scanHeaderValue(h, p.v + 1, "$,");
        s.prefix = unquoteHeader(h.slice(p.v + 1, e));
        p.v = e;
      }
      if (p.v < h.length && h[p.v] === "$") {
        e = scanHeaderValue(h, p.v + 1, ",");
        s.suffix = unquoteHeader(h.slice(p.v + 1, e));
        p.v = e;
      }
    }
    s.raw = h.slice(start, p.v);
    out.push(s);
    if (p.v >= h.length) break;
    const c = h[p.v];
    if (c === ",") { p.v++; continue; }
    if (c === "}" && inner) { p.v++; return out; }
    throw new Error("unexpected '" + c + "' in header");
  }
  if (inner) throw new Error("missing '}' in header");
  return out;
}

/** Canonical prompt layout: [instruction\n\n]Data:\n<payload>\n\nQuestion: <question>. */
export function layout(instruction: string, data: string, question: string): string {
  return (instruction ? instruction + "\n\n" : "") + "Data:\n" + data + "\n\nQuestion: " + question;
}

/** Data rows of a JDogo table payload (lines after the '@' header), or -1 when it is not a row table. */
export function tableRows(data: string): number {
  if (!data || data.length < 2 || data[0] !== "@" || data.startsWith("@=")) return -1;
  const nl = data.indexOf("\n");
  if (nl < 0) return -1;
  return data.slice(nl + 1).split("\n").filter((l) => l).length;
}

/**
 * Layout AUTO uses for JDogo tables: the data label carries the row count ("Data (60 rows):").
 * On Gemini 2.5 Flash this raised exact counting answers from 20/66 to 29/66 (p = 0.004).
 */
export function layoutCounted(instruction: string, data: string, question: string, numberRows = true): string {
  const rows = tableRows(data);
  if (rows < 0) return layout(instruction, data, question);
  let head = instruction ? instruction + "\n\n" : "";
  if (numberRows && rows >= NUMBER_ROWS_FROM) {
    // On by default: helps small models count long tables (benchmark run 2), for 5-10% more input tokens.
    const lines = data.split("\n");
    data = lines[0] + lines.slice(1).map((line, i) => "\n" + (i + 1) + ". " + line).join("");
    head = (instruction ? instruction + " " : "") + ROW_NUMBER_NOTE + "\n\n";
  }
  return head + "Data (" + rows + (rows === 1 ? " row" : " rows") + "):\n" + data + "\n\nQuestion: " + question;
}

/** Tables with at least this many rows are numbered (numberRows, on by default). */
export const NUMBER_ROWS_FROM = 20;
export const ROW_NUMBER_NOTE = "Rows are numbered 1., 2., ... to help counting; the numbers are not part of the data, and answers should not quote rows.";

/** True when payload is a simple CSV table without JDogo features. */
export function isPlainTable(payload: string): boolean {
  if (!payload || payload.length < 2 || payload[0] !== "@") return false;
  let end = payload.length;
  while (end > 0 && (payload[end - 1] === "\n" || payload[end - 1] === "\r")) end--;
  const s = end === payload.length ? payload : payload.slice(0, end);
  const nl = s.indexOf("\n");
  if (nl < 0) return false;
  const header = s.slice(1, nl);
  if (!header || header.startsWith(",") || header.endsWith(",") || header.includes(",,")) return false;
  let cols = 1;
  for (let i = 0; i < header.length; i++) {
    const c = header[i];
    if (c === ",") { cols++; continue; }
    if (!((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "-" || c === ".")) return false;
  }
  let lineStart = nl + 1;
  while (lineStart <= s.length) {
    let nextNl = s.indexOf("\n", lineStart);
    if (nextNl < 0) nextNl = s.length;
    const line = s.slice(lineStart, nextNl);
    if (!line || line.includes('"') || line.includes("\\")) return false;
    let cells = 1;
    let cellStart = 0;
    for (let i = 0; i <= line.length; i++) {
      if (i === line.length || line[i] === ",") {
        const cell = line.slice(cellStart, i);
        if (!cell || cell === "~") return false;
        if (i < line.length) cells++;
        cellStart = i + 1;
      }
    }
    if (cells !== cols) return false;
    if (nextNl === s.length) break;
    lineStart = nextNl + 1;
  }
  return true;
}

/** Full prompt for one question over data, in the layout JDogo AUTO sends. */
export function formatPrompt(data: unknown, question: string, plainCsv?: boolean, numberRows?: boolean): string {
  const payload = encodeLegibleKeys(data, question);
  if (plainCsv && isPlainTable(payload)) {
    return "Data:\n" + payload.slice(1) + "\n\nQuestion: " + question;
  }
  return layoutCounted(instructionFor(payload), payload, question, numberRows !== false);
}

