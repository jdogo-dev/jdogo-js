"use strict";
/**
 * JDogo 2.0 Document Codec for TypeScript / JavaScript.
 *
 * Lossless, order-preserving encoding of generic JSON-like trees
 * (objects, arrays, strings, numbers, booleans, null).
 * Matches com.jdogo.core.doc.DocCodec in Java byte-for-byte.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DocStreamWriter = exports.DocStreamReader = void 0;
exports.encodeValue = encodeValue;
exports.encode = encode;
exports.decode = decode;
exports.iterDecode = iterDecode;
exports.looksV1 = looksV1;
const ABSENT = Symbol("ABSENT");
const ANY = 0;
const OBJ = 1;
const ARR = 2;
const CONST = 3;
const DICT = 4;
const PREFIX = 5;
const DELTA = 6;
function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
}
function isInteger(v) {
    if (typeof v === "bigint")
        return true;
    if (typeof v === "number")
        return Number.isInteger(v) && Number.isSafeInteger(v);
    return false;
}
function looksNumeric(s) {
    if (!s || s.length === 0)
        return false;
    let i = 0;
    if (s[0] === "-")
        i++;
    const ds = i;
    while (i < s.length && s[i] >= "0" && s[i] <= "9")
        i++;
    const intDigits = i - ds;
    let frac = 0;
    if (i < s.length && s[i] === ".") {
        i++;
        const fs = i;
        while (i < s.length && s[i] >= "0" && s[i] <= "9")
            i++;
        frac = i - fs;
        if (frac === 0)
            return false;
    }
    if (intDigits === 0 && frac === 0)
        return false;
    if (i < s.length && (s[i] === "e" || s[i] === "E")) {
        i++;
        if (i < s.length && (s[i] === "+" || s[i] === "-"))
            i++;
        const es = i;
        while (i < s.length && s[i] >= "0" && s[i] <= "9")
            i++;
        if (i === es)
            return false;
    }
    return i === s.length;
}
function unsafeChar(ch, inWrap) {
    const code = ch.charCodeAt(0);
    return (code < 0x20 ||
        ch === "," ||
        ch === "[" ||
        ch === "]" ||
        ch === "{" ||
        ch === "}" ||
        ch === '"' ||
        ch === "\\" ||
        ch === ";" ||
        (inWrap && (ch === "(" || ch === ")")));
}
/** Leading or trailing space or tab: readers ignore whitespace around unquoted text, as JSON does. */
function edgeSpace(s) {
    const a = s[0], b = s[s.length - 1];
    return a === " " || a === "\t" || b === " " || b === "\t";
}
function needsQuoteRaw(s, inWrap, prefix) {
    if (s.length === 0 || edgeSpace(s))
        return true;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        // An affix with + $ ^ must be quoted: the decoder reads a prefix up to '$' and a suffix up to '^' or '+'
        if (unsafeChar(ch, inWrap) || (prefix && (ch === "+" || ch === "$" || ch === "^")))
            return true;
    }
    return false;
}
function needsQuoteValue(s, inWrap, top) {
    if (s.length === 0 || edgeSpace(s))
        return true;
    if (top && s[0] === "@")
        return true;
    for (let i = 0; i < s.length; i++) {
        if (unsafeChar(s[i], inWrap))
            return true;
    }
    if (s === "~" || s === "true" || s === "false" || s === "null" || s === "^")
        return true;
    return looksNumeric(s);
}
function quote(s) {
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
                }
                else {
                    out += c;
                }
            }
        }
    }
    return out + '"';
}
function writeRawString(s, inWrap) {
    return needsQuoteRaw(s, inWrap, false) ? quote(s) : s;
}
function writeString(s, inWrap, top) {
    return needsQuoteValue(s, inWrap, top) ? quote(s) : s;
}
// Characters that must be quoted in a key: the same set as Java's DocEscaper.UNSAFE_KEY. Header syntax uses
// '=', '@', '?', '+', '^' and '$' as markers, so a key such as '$schema' has to be quoted.
const UNSAFE_KEY_CHARS = new Set([",", "[", "]", "{", "}", "(", ")", '"', "\\", ";", "=", ":", "@", "?", "+", "^", "$"]);
function writeKey(k) {
    if (k.length === 0 || edgeSpace(k))
        return quote(k);
    for (let i = 0; i < k.length; i++) {
        const ch = k[i];
        if (ch.charCodeAt(0) < 0x20 || UNSAFE_KEY_CHARS.has(ch))
            return quote(k);
    }
    return k;
}
function numToken(n) {
    if (typeof n === "bigint")
        return n.toString();
    if (Number.isNaN(n) || !Number.isFinite(n))
        return "null";
    let s = n.toString();
    if (s.startsWith("0."))
        return s.slice(1);
    if (s.startsWith("-0."))
        return "-" + s.slice(2);
    return s;
}
function writeInline(v, inWrap, top) {
    if (v === null || v === undefined)
        return "~";
    if (typeof v === "boolean")
        return v ? "true" : "false";
    if (typeof v === "number" || typeof v === "bigint")
        return numToken(v);
    if (typeof v === "string")
        return writeString(v, inWrap, top);
    if (Array.isArray(v)) {
        let out = "[";
        for (let i = 0; i < v.length; i++) {
            if (i > 0)
                out += ","; // ',' as the Java reference codec writes it (decoders accept ',' and ';')
            out += writeInline(v[i], inWrap, false);
        }
        return out + "]";
    }
    if (isPlainObject(v)) {
        let out = "{";
        const entries = Object.entries(v);
        for (let i = 0; i < entries.length; i++) {
            if (i > 0)
                out += ",";
            out += writeKey(entries[i][0]) + ":" + writeInline(entries[i][1], inWrap, false);
        }
        return out + "}";
    }
    return writeString(String(v), inWrap, top);
}
// ------------------------------------------------------------------ schema builder
function cellCount(fields) {
    let count = 0;
    for (const f of fields) {
        if (f.kind === CONST)
            continue;
        if (f.kind === OBJ && !f.wrapped && f.sub)
            count += cellCount(f.sub);
        else
            count++;
    }
    return count;
}
/**
 * One column order that keeps every row's own key order (as the Java codec does): a topological sort of
 * "a comes before b" taken from each row, ties broken by first appearance. Null if rows disagree.
 */
function collectKeys(maps) {
    const firstSeen = new Map();
    const succ = new Map();
    const indeg = new Map();
    for (const m of maps) {
        let prev = null;
        for (const k of Object.keys(m)) {
            if (!firstSeen.has(k)) {
                firstSeen.set(k, firstSeen.size);
                indeg.set(k, 0);
            }
            if (prev !== null) {
                let nxt = succ.get(prev);
                if (!nxt) {
                    nxt = new Set();
                    succ.set(prev, nxt);
                }
                if (!nxt.has(k)) {
                    nxt.add(k);
                    indeg.set(k, indeg.get(k) + 1);
                }
            }
            prev = k;
        }
    }
    const ready = [...indeg.entries()].filter(([, d]) => d === 0).map(([k]) => k);
    const order = [];
    while (ready.length > 0) {
        // Ties by first appearance; the ready list is small, so a linear scan is fine.
        let best = 0;
        for (let i = 1; i < ready.length; i++) {
            if (firstSeen.get(ready[i]) < firstSeen.get(ready[best]))
                best = i;
        }
        const k = ready.splice(best, 1)[0];
        order.push(k);
        for (const nx of succ.get(k) ?? []) {
            const d = indeg.get(nx) - 1;
            indeg.set(nx, d);
            if (d === 0)
                ready.push(nx);
        }
    }
    return order.length === firstSeen.size ? order : null;
}
/** ASCII digits written the way a number is written back: no leading zero (except "0" itself). */
/** sameValue for lists and objects too: same types, same keys in the same order, same items. */
function deepSame(a, b) {
    if (Array.isArray(a))
        return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepSame(x, b[i]));
    if (a !== null && typeof a === "object") {
        if (b === null || typeof b !== "object" || Array.isArray(b))
            return false;
        const ka = Object.keys(a), kb = Object.keys(b);
        return ka.length === kb.length && ka.every((k, i) => k === kb[i] && deepSame(a[k], b[k]));
    }
    return typeof a === typeof b && Object.is(a, b);
}
function copyDeep(v) {
    if (Array.isArray(v))
        return v.map(copyDeep);
    if (v !== null && typeof v === "object") {
        const o = {};
        for (const k of Object.keys(v))
            o[k] = copyDeep(v[k]);
        return o;
    }
    return v;
}
const BOUNDARY_SEPARATORS = "_-:/.@#";
/** The Java codec's snapSuffix: the longest common suffix after the prefix, cut so that it starts at a
 *  separator ('@company.internal', '/END'), never inside a word or number. */
function snapSuffix(strs, pfxLen) {
    if (strs.length === 0 || strs.some((s) => s.length <= pfxLen))
        return "";
    const rest = strs.map((s) => s.slice(pfxLen));
    const k = Math.min(...rest.map((r) => r.length));
    let common = 0;
    while (common < k && rest.every((r) => r[r.length - 1 - common] === rest[0][rest[0].length - 1 - common]))
        common++;
    if (common === 0)
        return "";
    const sfx = rest[0].slice(rest[0].length - common);
    for (let i = 0; i < sfx.length; i++) {
        if (BOUNDARY_SEPARATORS.includes(sfx[i]))
            return sfx.slice(i);
    }
    return "";
}
// ------------------------------------------------------------------ column choices (port of the Java codec's optimizeLeaf)
const isLetter = (c) => /\p{L}/u.test(c);
const isSpace = (c) => /\s/u.test(c);
/** The Java codec's calibrated token estimate: digit runs cost 1 per 3, letter runs 1 per 4, other symbols 1. */
function tokEst(s) {
    let tokens = 0, i = 0;
    const n = s.length;
    while (i < n) {
        const c = s[i];
        let j = i;
        if (c >= "0" && c <= "9") {
            while (j < n && s[j] >= "0" && s[j] <= "9")
                j++;
            tokens += Math.floor((j - i + 2) / 3);
        }
        else if (isLetter(c)) {
            while (j < n && isLetter(s[j]))
                j++;
            tokens += Math.max(1, Math.floor((j - i + 2) / 4));
        }
        else if (isSpace(c)) {
            j++;
        }
        else {
            j++;
            tokens++;
        }
        i = j;
    }
    return tokens;
}
const tokEstStr = (s) => (s.length === 0 ? 1 : tokEst(s) + (needsQuoteRaw(s, false, false) ? 2 : 0));
const rawAffix = (p) => (needsQuoteRaw(p, false, true) ? quote(p) : p);
const digitsOf = (x) => (x < 0n ? (-x).toString().length + 1 : x.toString().length);
/** The Java codec's snapPrefix: the common prefix, cut after its last separator, or after a letter that every
 *  value follows with a digit ('ORD-' in 'ORD-1', 'v' in 'v12'). */
function snapPrefix(strs) {
    let lcp = strs[0];
    for (let i = 1; i < strs.length; i++) {
        const s = strs[i];
        let k = 0;
        const m = Math.min(lcp.length, s.length);
        while (k < m && lcp[k] === s[k])
            k++;
        if (k === 0)
            return "";
        lcp = lcp.slice(0, k);
    }
    let best = 0;
    for (let i = 0; i < lcp.length; i++) {
        const c = lcp[i];
        if (BOUNDARY_SEPARATORS.includes(c))
            best = i + 1;
        else if (isLetter(c) && strs.every((s) => s.length > i + 1 && s[i + 1] >= "0" && s[i + 1] <= "9"))
            best = i + 1;
    }
    if (best > 0) {
        const code = lcp.charCodeAt(best - 1);
        if (code >= 0xd800 && code <= 0xdbff)
            best--; // never split a surrogate pair
    }
    return lcp.slice(0, best);
}
const canonicalInt = (s) => s.length > 0 && s.length <= 17 && /^[0-9]+$/.test(s) && (s.length === 1 || s[0] !== "0");
/** Choose a column form exactly as the Java codec does. Returns true when one was chosen. */
function optimizeLeaf(f, vals) {
    const first = vals[0];
    if (vals.every((v) => deepSame(v, first))) {
        f.kind = CONST;
        f.constVal = first;
        return true;
    }
    const n = vals.length;
    const LIMIT = 1n << 63n;
    if (n >= 4 && vals.every(isInteger)) {
        const nums = vals.map((v) => BigInt(v));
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
    if (!vals.every((v) => typeof v === "string"))
        return false;
    const strs = vals;
    const distinct = [...new Set(strs)];
    const pfx = snapPrefix(strs);
    const sfx = snapSuffix(strs, pfx.length);
    const canDict = n >= 4 && distinct.length <= 99 && distinct.length * 2 <= n;
    const canAffix = n >= 3 && (pfx.length >= 2 || sfx.length >= 2);
    if (!canDict && !canAffix)
        return false;
    const plain = strs.reduce((a, v) => a + tokEstStr(v), 0);
    let bestCost = plain * 0.95;
    let best = null;
    let prefixDelta = false;
    if (canDict) {
        const dc = distinct.reduce((a, k) => a + tokEstStr(k) + 1, 0) + n;
        if (dc < bestCost) {
            bestCost = dc;
            best = "dict";
        }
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
        if (pd < pc && pd < bestCost) {
            bestCost = pd;
            best = "affix";
            prefixDelta = true;
        }
        else if (pc < bestCost) {
            bestCost = pc;
            best = "affix";
            prefixDelta = false;
        }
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
function isCanonicalUint(s) {
    return s.length <= 17 && /^(0|[1-9][0-9]*)$/.test(s); // at most 17 digits, like Java's canonicalInt
}
function buildFields(maps, o) {
    const keys = collectKeys(maps);
    if (keys === null || keys.length === 0)
        return null;
    const fields = [];
    for (const k of keys) {
        const f = { name: k, kind: ANY };
        const values = maps.map(m => (k in m ? m[k] : ABSENT));
        const nonAbsent = values.filter(v => v !== ABSENT);
        const nonNull = nonAbsent.filter(v => v !== null && v !== undefined);
        let handled = false;
        if (o.nest && nonNull.length > 0) {
            // 1. Nested objects
            if (nonNull.every(isPlainObject)) {
                const subMaps = nonNull;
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
                const listOfLists = nonNull;
                const allItems = [];
                let ok = true;
                let anyItems = false;
                let hasNullItem = false;
                for (const list of listOfLists) {
                    for (const item of list) {
                        if (item === null || item === undefined) {
                            hasNullItem = true;
                        }
                        else if (isPlainObject(item)) {
                            allItems.push(item);
                            anyItems = true;
                        }
                        else {
                            ok = false;
                            break;
                        }
                    }
                    if (!ok)
                        break;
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
            if (optimizeLeaf(f, nonAbsent)) {
                fields.push(f);
                continue;
            }
        }
        fields.push(f);
    }
    return fields;
}
// ------------------------------------------------------------------ table writer
function writeHeaderSpecs(fields) {
    const parts = [];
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
                if (f.prefix)
                    s += "^" + (needsQuoteRaw(f.prefix, false, true) ? quote(f.prefix) : f.prefix);
                if (f.suffix)
                    s += "$" + (needsQuoteRaw(f.suffix, false, true) ? quote(f.suffix) : f.suffix);
                if (f.delta)
                    s += "+";
                break;
            case DELTA:
                s += "+";
                break;
        }
        parts.push(s);
    }
    return parts.join(",");
}
function writeFields(fields, m, started, inWrap) {
    let out = "";
    for (const f of fields) {
        if (f.kind === CONST)
            continue;
        const present = f.name in m;
        const v = present ? m[f.name] : ABSENT;
        if (f.kind === OBJ) {
            if (!f.wrapped) {
                out += writeFields(f.sub || [], v || {}, started, inWrap);
            }
            else {
                if (started[0])
                    out += ",";
                started[0] = true;
                if (v === ABSENT) {
                    // empty
                }
                else if (v === null || v === undefined) {
                    out += "~";
                }
                else {
                    out += "(" + writeFields(f.sub || [], v, [false], true) + ")";
                }
            }
        }
        else if (f.kind === ARR) {
            if (started[0])
                out += ",";
            started[0] = true;
            if (v === ABSENT) {
                // empty
            }
            else if (v === null || v === undefined) {
                out += "~";
            }
            else {
                out += "[";
                const arr = v;
                for (let i = 0; i < arr.length; i++) {
                    if (i > 0)
                        out += ";";
                    const item = arr[i];
                    if (f.wrapped) {
                        if (item === null || item === undefined)
                            out += "~";
                        else
                            out += "(" + writeFields(f.sub || [], item, [false], true) + ")";
                    }
                    else {
                        out += writeFields(f.sub || [], item || {}, [false], inWrap);
                    }
                }
                out += "]";
            }
        }
        else {
            if (started[0])
                out += ",";
            started[0] = true;
            if (v !== ABSENT) {
                if (!inWrap && f.kind === ANY && f.prevVal !== undefined && f.prevVal !== null && Object.is(v, f.prevVal) && isRepeatShorter(v)) {
                    out += "^";
                }
                else {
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
function isRepeatShorter(v) {
    if (typeof v === "string") {
        return v.length > 1 || needsQuoteValue(v, false, false);
    }
    if (typeof v === "boolean")
        return false;
    if (typeof v === "bigint")
        return v <= -10n || v >= 10n;
    if (typeof v === "number") {
        if (!Number.isInteger(v))
            return true;
        return v <= -10 || v >= 10;
    }
    return false;
}
function writeLeaf(f, v, inWrap) {
    if (f.kind === DICT) {
        return String(f.dictIndex?.get(v) ?? 0);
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
        if (suf.startsWith("~") || suf.startsWith("^"))
            return quote(suf);
        return writeRawString(suf, inWrap);
    }
    if (f.kind === DELTA) {
        const cur = BigInt(v);
        const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
        const diff = f.prev === undefined ? cur : cur - prev;
        f.prev = cur;
        return diff.toString();
    }
    return writeInline(v, inWrap, false);
}
function encodeTable(prefix, fields, maps, keys) {
    for (const f of fields) {
        f.prev = undefined;
        f.prevVal = undefined;
    }
    let out = prefix + writeHeaderSpecs(fields);
    for (let i = 0; i < maps.length; i++) {
        out += "\n";
        const started = [false];
        if (keys !== null) {
            out += writeRawString(keys[i], false);
            started[0] = true;
        }
        const row = writeFields(fields, maps[i], started, false);
        if (keys === null && row.length === 0)
            return null; // a blank row would be ambiguous, as in Java
        out += row;
    }
    return out;
}
function encodeMatrix(coll) {
    // As in Java: every row non-empty and scalar only, or the matrix form would lose data.
    for (const row of coll) {
        if (row.length === 0 || row.some((x) => Array.isArray(x) || (x !== null && typeof x === "object")))
            return null;
    }
    let out = "@[]";
    for (const row of coll) {
        out += "\n";
        out += row.map(cell => writeInline(cell, false, false)).join(",");
    }
    return out;
}
function encodeWith(v, o) {
    if (Array.isArray(v)) {
        if (v.length === 0)
            return null;
        if (v.every(isPlainObject)) {
            const maps = v;
            const fields = buildFields(maps, o);
            if (!fields || cellCount(fields) === 0)
                return null;
            return encodeTable("@", fields, maps, null);
        }
        if (v.length >= 2 && v.every(Array.isArray)) {
            return encodeMatrix(v);
        }
        return null;
    }
    if (isPlainObject(v)) {
        const entries = Object.entries(v);
        if (entries.length === 0)
            return null;
        if (entries.length >= 2 && entries.every(([, val]) => isPlainObject(val))) {
            const maps = entries.map(([, val]) => val);
            const fields = buildFields(maps, o);
            if (fields && cellCount(fields) > 0) {
                return encodeTable("@{}", fields, maps, entries.map(([k]) => k));
            }
        }
        const one = [v];
        const fields = buildFields(one, o);
        if (!fields || cellCount(fields) === 0)
            return null;
        return encodeTable("@=", fields, one, null);
    }
    return null;
}
/** One value on one line, readable on its own by decode(); a string that would start a document is quoted. */
function encodeValue(v) {
    return writeInline(v, false, true);
}
function encode(v) {
    const o = { nest: true, opt: true };
    let best = encodeWith(v, o);
    if (best !== null && o.sawNested) {
        const flat = encodeWith(v, { nest: false, opt: true });
        if (flat !== null && flat.length < best.length)
            best = flat;
    }
    if (best === null || best.length < 256) {
        const inline = writeInline(v, false, true);
        if (best === null || inline.length <= best.length)
            best = inline;
    }
    return best;
}
// ------------------------------------------------------------------ decoder
class Cursor {
    constructor(s, maxDepth, maxCollection) {
        this.p = 0;
        this.depth = 0;
        this.s = s;
        this.maxDepth = maxDepth;
        this.maxCollection = maxCollection;
    }
    eof() {
        return this.p >= this.s.length;
    }
    peek() {
        return this.s[this.p];
    }
    expect(c) {
        if (c === "\n" && this.s.startsWith("\r\n", this.p))
            this.p++; // Windows line endings, as Java accepts them
        if (this.eof() || this.s[this.p] !== c) {
            throw this.err(`expected '${c}'`);
        }
        this.p++;
    }
    err(msg) {
        return new Error(`Invalid JDogo document at offset ${this.p}: ${msg}`);
    }
    enter() {
        if (++this.depth > this.maxDepth) {
            throw new Error(`Maximum deserialization depth exceeded: ${this.depth} > ${this.maxDepth}`);
        }
    }
    leave() {
        this.depth--;
    }
}
function parseQuoted(c) {
    c.expect('"');
    let out = "";
    while (!c.eof()) {
        const ch = c.peek();
        c.p++;
        if (ch === '"')
            return out;
        if (ch === "\\") {
            if (c.eof())
                throw c.err("unterminated string escape");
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
                    const hex = c.s.slice(c.p, c.p + 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex))
                        throw c.err("invalid unicode escape");
                    c.p += 4;
                    out += String.fromCharCode(parseInt(hex, 16));
                    break;
                }
                default:
                    throw c.err(`invalid escape \\${esc}`); // as Java and Python: only JSON escapes are allowed
            }
        }
        else {
            out += ch;
        }
    }
    throw c.err("unterminated quoted string");
}
/**
 * A bare value runs to the next ',', ']', '}', ';' or line end (and ')' inside a wrap), as in Java:
 * ':' and brackets inside it are text (timestamps, URLs, "key: value").
 */
/** Whitespace between tokens means nothing, as in JSON: spaces and tabs, and line breaks inside brackets. */
function skipWs(c, newlines = false) {
    const s = c.s, n = s.length;
    let p = c.p;
    while (p < n) {
        const ch = s[p];
        if (ch === " " || ch === "\t" || (newlines && (ch === "\n" || ch === "\r")))
            p++;
        else
            break;
    }
    c.p = p;
}
/** Without a regex: this runs on every bare token. */
function trimEnd(t) {
    let e = t.length;
    if (e === 0)
        return t;
    let ch = t.charCodeAt(e - 1);
    if (ch !== 32 && ch !== 9)
        return t;
    while (e > 0 && ((ch = t.charCodeAt(e - 1)) === 32 || ch === 9))
        e--;
    return t.slice(0, e);
}
/** Whether the first non-whitespace character is '@', without copying the text. */
function startsWithHeader(s) {
    for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13)
            return ch === 64;
    }
    return false;
}
function parseValueToken(c, inWrap) {
    const start = c.p;
    while (!c.eof()) {
        const ch = c.peek();
        if (ch === "," || ch === "\n" || ch === "\r" || ch === "]" || ch === "}" || ch === ";" || (inWrap && ch === ")"))
            break;
        c.p++;
    }
    let e = c.p, code;
    while (e > start && ((code = c.s.charCodeAt(e - 1)) === 32 || code === 9))
        e--; // trailing spaces are not text
    return c.s.slice(start, e);
}
function parseToken(c, inWrap) {
    const start = c.p;
    while (!c.eof()) {
        const ch = c.peek();
        if (ch === "," ||
            ch === "\n" ||
            ch === "\r" ||
            ch === "[" ||
            ch === "]" ||
            ch === "{" ||
            ch === "}" ||
            ch === ":" ||
            ch === ";" ||
            (inWrap && (ch === "(" || ch === ")"))) {
            break;
        }
        c.p++;
    }
    return trimEnd(c.s.slice(start, c.p));
}
/** One value, with the whitespace around it skipped (line breaks too when newlines, inside brackets). */
function parseValue(c, inWrap, newlines = false) {
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
        skipWs(c, newlines);
    const v = parseValueRaw(c, inWrap);
    if (v !== ABSENT && c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
        skipWs(c, newlines);
    return v;
}
function parseValueRaw(c, inWrap) {
    if (c.eof())
        return ABSENT;
    const ch = c.peek();
    if (ch === "," ||
        ch === "\n" ||
        ch === "\r" ||
        ch === "]" ||
        ch === "}" ||
        ch === ";" ||
        (inWrap && ch === ")")) {
        return ABSENT;
    }
    if (ch === '"')
        return parseQuoted(c);
    if (ch === "[") {
        c.enter();
        c.p++;
        const list = [];
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
            skipWs(c, true);
        while (!c.eof() && c.peek() !== "]") {
            if (list.length >= c.maxCollection)
                throw new Error("Maximum collection size exceeded");
            const v = parseValueRaw(c, inWrap); // whitespace before it is already skipped
            if (v === ABSENT)
                throw c.err("empty array element"); // as Java: never invent a null
            list.push(v);
            if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                skipWs(c, true);
            if (!c.eof() && (c.peek() === ";" || c.peek() === ",")) {
                c.p++;
                if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                    skipWs(c, true);
                if (!c.eof() && c.peek() === "]")
                    throw c.err("empty array element"); // trailing comma, as Java rejects it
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
        const obj = {};
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
            skipWs(c, true);
        while (!c.eof() && c.peek() !== "}") {
            let key;
            if (c.peek() === '"') {
                key = parseQuoted(c);
                if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                    skipWs(c, true);
            }
            else {
                const start = c.p; // as Java: an unquoted key runs to the ':'
                while (!c.eof() && c.peek() !== ":")
                    c.p++;
                key = c.s.slice(start, c.p).replace(/[ \t\r\n]+$/, "");
            }
            c.expect(":");
            if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                skipWs(c, true);
            const v = parseValueRaw(c, inWrap);
            if (v === ABSENT)
                throw c.err("empty object value"); // as Java: never invent a null
            obj[key] = v;
            if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                skipWs(c, true);
            if (!c.eof() && c.peek() === ",") {
                c.p++;
                if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                    skipWs(c, true);
                if (!c.eof() && c.peek() === "}")
                    throw c.err("trailing comma in object"); // as Java
                continue;
            }
            break;
        }
        c.expect("}");
        c.leave();
        return obj;
    }
    const tok = parseValueToken(c, inWrap);
    if (tok === "~")
        return null;
    if (tok === "true")
        return true;
    if (tok === "false")
        return false;
    if (tok === "null")
        return null;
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
function finiteNumber(tok, c) {
    const f = Number(tok);
    if (!Number.isFinite(f))
        throw c.err(`number out of range: ${tok.slice(0, 40)}`);
    return f;
}
function parseSpecs(c) {
    c.enter();
    const fields = [];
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
function parseSpec(c) {
    let name;
    skipWs(c);
    if (!c.eof() && c.peek() === '"') {
        name = parseQuoted(c);
        skipWs(c);
    }
    else {
        const start = c.p;
        while (!c.eof() && "{[?=@+^$,}\n\r".indexOf(c.peek()) < 0)
            c.p++;
        name = trimEnd(c.s.slice(start, c.p));
        if (name.length === 0)
            throw c.err("expected a field name"); // as Java; an empty name must be written as ""
    }
    const f = { name, kind: ANY };
    if (c.eof())
        return f;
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
            const v = parseValue(c, false);
            if (v === ABSENT)
                throw c.err("empty constant");
            f.kind = CONST;
            f.constVal = v;
            break;
        }
        case "@": {
            c.p++;
            f.kind = DICT;
            f.dict = [];
            while (true) {
                // Read like Java's readRaw: up to , ] } ; or the line end; ':' and brackets are text.
                f.dict.push(c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, false));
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
                    if (f.kind !== PREFIX)
                        f.kind = DELTA;
                    f.delta = true;
                    continue;
                }
                f.kind = PREFIX;
                let val;
                if (!c.eof() && c.peek() === '"') {
                    val = parseQuoted(c);
                }
                else {
                    const stop = "+,}\n\r;" + (mod === "^" ? "$" : "^");
                    const start = c.p;
                    while (!c.eof() && stop.indexOf(c.peek()) < 0)
                        c.p++;
                    val = trimEnd(c.s.slice(start, c.p));
                }
                if (mod === "^")
                    f.prefix = val;
                else
                    f.suffix = val;
            }
            break;
        }
        default:
            break;
    }
    return f;
}
function parseFields(c, fields, target, started, inWrap) {
    for (const f of fields) {
        if (f.kind === CONST) {
            target[f.name] = copyDeep(f.constVal); // each row gets its own copy of a constant list or object
            continue;
        }
        if (f.kind === OBJ && !f.wrapped) {
            // An unwrapped object writes no separator of its own: its fields are cells of this row.
            // (Consuming a ',' here as well swallowed one empty cell and shifted every later value.)
            const sub = {};
            parseFields(c, f.sub || [], sub, started, inWrap);
            target[f.name] = sub;
            continue;
        }
        if (started[0]) {
            if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
                skipWs(c);
            c.expect(","); // as Java: every cell after the first needs its ',', so a cut-off row is an error
        }
        started[0] = true;
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
            skipWs(c);
        if (f.kind === OBJ) {
            if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
                // absent
            }
            else if (c.peek() === "~") {
                c.p++;
                target[f.name] = null;
            }
            else if (c.peek() === "(") {
                c.p++;
                const sub = {};
                parseFields(c, f.sub || [], sub, [false], true);
                c.expect(")");
                target[f.name] = sub;
            }
        }
        else if (f.kind === ARR) {
            if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
                // absent
            }
            else if (c.peek() === "~") {
                c.p++;
                target[f.name] = null;
            }
            else if (c.peek() === "[") {
                c.p++;
                const list = [];
                // As Java: '[]' is empty; otherwise every item up to ']' is read, one per ';'. A wrapped item is
                // '(...)' or '~' (anything else is an error, not skipped); an unwrapped item may be empty.
                if (!c.eof() && c.peek() === "]") {
                    c.p++;
                }
                else {
                    while (true) {
                        if (list.length >= c.maxCollection)
                            throw new Error("Maximum collection size exceeded");
                        if (f.wrapped) {
                            if (!c.eof() && c.peek() === "~") {
                                c.p++;
                                list.push(null);
                            }
                            else {
                                c.expect("(");
                                const sub = {};
                                parseFields(c, f.sub || [], sub, [false], true);
                                c.expect(")");
                                list.push(sub);
                            }
                        }
                        else {
                            const sub = {};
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
        }
        else {
            // An empty cell (field absent) ends at ',' or the line, or at ';' / ']' inside a list item
            // and ')' inside a wrap.
            const ch = c.eof() ? "" : c.peek();
            if (c.eof() || ch === "," || ch === "\n" || ch === "\r" || ch === ";" || ch === "]" || (inWrap && ch === ")")) {
                // absent
            }
            else {
                const v = parseLeaf(c, f, inWrap);
                if (v !== ABSENT)
                    target[f.name] = v;
            }
        }
    }
    if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
        skipWs(c);
}
function parseLeaf(c, f, inWrap) {
    if (f.kind === DICT) {
        const idxTok = parseToken(c, inWrap);
        // As Java: an index outside the dictionary is an error, not a value.
        if (!/^[0-9]+$/.test(idxTok) || Number(idxTok) >= (f.dict?.length ?? 0))
            throw c.err(`dictionary index out of range: ${idxTok}`);
        return f.dict[Number(idxTok)];
    }
    if (f.kind === PREFIX) {
        if (!c.eof() && c.peek() === "~") {
            c.p++;
            return null;
        }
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
    if (!inWrap && c.peek() === "^") {
        let q = c.p + 1;
        while (q < c.s.length && (c.s[q] === " " || c.s[q] === "\t"))
            q++;
        const nextChar = q < c.s.length ? c.s[q] : "";
        if (q >= c.s.length || nextChar === "," || nextChar === "]" || nextChar === "}" || nextChar === ";" || nextChar === "\n" || nextChar === "\r" || (inWrap && nextChar === ")")) {
            c.p++;
            return f.prevVal;
        }
    }
    const v = parseValueRaw(c, inWrap); // parseFields has skipped the spaces before the cell
    if (v !== ABSENT) {
        f.prevVal = v;
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
            skipWs(c);
    }
    return v;
}
/**
 * A difference cell: an optional '-' and ASCII digits, as Java reads it. BigInt() also takes '+50', ' 50' and
 * '0x10', which no writer produces.
 */
/** The running value of a difference column; as Java, outside 64 bits is an error. */
function addDelta(prev, diff, c) {
    const cur = prev === undefined ? diff : prev + diff;
    const lo = -(2n ** 63n), hi = 2n ** 63n - 1n;
    if (diff < lo || diff > hi || cur < lo || cur > hi)
        throw c.err("integer out of range");
    return cur;
}
function deltaInt(tok, c) {
    if (!/^-?[0-9]+$/.test(tok))
        throw c.err(`expected integer, got ${JSON.stringify(tok.slice(0, 40))}`);
    return BigInt(tok);
}
const HYBRID_NUMBER_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
function readHybridScalar(c, denseCell) {
    if (c.eof())
        throw c.err("missing value");
    const ch = c.peek();
    if (ch === '"')
        return parseQuoted(c);
    if (!denseCell && (ch === "{" || ch === "["))
        return parseValue(c, false);
    const start = c.p;
    while (!c.eof()) {
        const x = c.peek();
        if (x === " " || x === "\n" || (denseCell && x === ","))
            break;
        c.p++;
    }
    const tok = c.s.slice(start, c.p);
    if (!tok)
        throw c.err("empty value");
    if (tok === "~")
        return null;
    if (tok === "true")
        return true;
    if (tok === "false")
        return false;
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
function decodeHybrid(c) {
    c.p = 2;
    const dense = [];
    while (!c.eof() && c.peek() !== "\n") {
        const st = c.p;
        while (!c.eof() && c.peek() !== "," && c.peek() !== "\n")
            c.p++;
        dense.push(c.s.slice(st, c.p));
        if (!c.eof() && c.peek() === ",")
            c.p++;
    }
    const rows = [];
    while (!c.eof()) {
        c.expect("\n");
        if (rows.length >= c.maxCollection)
            throw new Error("Maximum collection size exceeded");
        const row = {};
        dense.forEach((name, i) => {
            if (i > 0)
                c.expect(",");
            row[name] = readHybridScalar(c, true);
        });
        let first = dense.length === 0;
        while (!c.eof() && c.peek() !== "\n") {
            if (!first)
                c.expect(" ");
            first = false;
            const st = c.p;
            while (!c.eof() && c.peek() !== "=" && c.peek() !== " " && c.peek() !== "\n")
                c.p++;
            const key = c.s.slice(st, c.p);
            if (!key)
                throw c.err("empty field name");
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
function decode(text, maxDepth = 64, maxCollection = 100000) {
    try {
        return decodeDocument(text, maxDepth, maxCollection);
    }
    catch (e) {
        if (e instanceof RangeError)
            throw new Error("Invalid JDogo document: nesting is too deep for this JavaScript stack");
        throw e;
    }
}
function decodeDocument(text, maxDepth, maxCollection) {
    if (text.charCodeAt(0) === 0xfeff)
        text = text.slice(1); // a byte-order mark is not part of the document
    let end = text.length;
    while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r"))
        end--;
    const s = end === text.length ? text : text.slice(0, end);
    if (!s || /^[ \t\r\n]*$/.test(s))
        return null; // empty or whitespace only reads as nothing
    const c = new Cursor(s, maxDepth, maxCollection);
    if (!startsWithHeader(s)) {
        const v = parseValue(c, false, true);
        if (v === ABSENT)
            throw c.err("empty value");
        if (!c.eof())
            throw c.err("unexpected trailing data");
        return v;
    }
    c.p = 1;
    if (s.startsWith(":", 1))
        return decodeHybrid(c);
    if (s.startsWith("[]", 1)) {
        c.p = 3;
        const rows = [];
        while (!c.eof()) {
            c.expect("\n");
            if (rows.length >= c.maxCollection)
                throw new Error("Maximum collection size exceeded");
            const row = [];
            while (true) {
                const v = parseValue(c, false);
                if (v === ABSENT)
                    throw c.err("empty matrix cell");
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
    }
    else if (s.startsWith("{}", 1)) {
        mode = 2;
        c.p = 3;
    }
    const fields = parseSpecs(c);
    for (const f of fields) {
        f.prev = undefined;
        f.prevVal = undefined;
    }
    if (mode === 0) {
        const rows = [];
        while (!c.eof()) {
            c.expect("\n");
            if (rows.length >= c.maxCollection)
                throw new Error("Maximum collection size exceeded");
            const row = {};
            parseFields(c, fields, row, [false], false);
            rows.push(row);
        }
        return rows;
    }
    if (mode === 1) {
        if (!c.eof()) {
            c.expect("\n");
            const obj = {};
            parseFields(c, fields, obj, [false], false);
            if (!c.eof())
                throw c.err("unexpected trailing data"); // as Java: nothing may follow the one row
            return obj;
        }
        throw c.err("a single-object document ('@=') needs its row"); // as Java; '{}' is written inline
    }
    // mode 2: keyed
    const map = {};
    while (!c.eof()) {
        c.expect("\n");
        if (Object.keys(map).length >= c.maxCollection)
            throw new Error("Maximum collection size exceeded");
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
            skipWs(c);
        const key = c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, false); // like Java readRaw: ':' is text
        const row = {};
        parseFields(c, fields, row, [true], false);
        map[key] = row;
    }
    return map;
}
function* iterDecode(text, maxDepth = 64) {
    if (text.charCodeAt(0) === 0xfeff)
        text = text.slice(1);
    let end = text.length;
    while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r"))
        end--;
    const s = end === text.length ? text : text.slice(0, end);
    if (!s || /^[ \t\r\n]*$/.test(s))
        return;
    const c = new Cursor(s, maxDepth, 100000000);
    if (!startsWithHeader(s)) {
        const v = parseValue(c, false, true);
        if (v === ABSENT)
            throw c.err("empty value");
        if (!c.eof())
            throw c.err("unexpected trailing data");
        if (Array.isArray(v)) {
            for (const item of v)
                yield item;
        }
        else {
            yield v;
        }
        return;
    }
    c.p = 1;
    if (s.startsWith(":", 1)) {
        const dense = [];
        c.p = 2;
        while (!c.eof() && c.peek() !== "\n") {
            if (dense.length > 0)
                c.expect(",");
            const st = c.p;
            while (!c.eof() && c.peek() !== "," && c.peek() !== "\n")
                c.p++;
            const name = c.s.slice(st, c.p);
            if (!name)
                throw c.err("empty dense column name");
            dense.push(name);
        }
        while (!c.eof()) {
            c.expect("\n");
            const row = {};
            dense.forEach((name, i) => {
                if (i > 0)
                    c.expect(",");
                row[name] = readHybridScalar(c, true);
            });
            let first = dense.length === 0;
            while (!c.eof() && c.peek() !== "\n") {
                if (!first)
                    c.expect(" ");
                first = false;
                const st = c.p;
                while (!c.eof() && c.peek() !== "=" && c.peek() !== " " && c.peek() !== "\n")
                    c.p++;
                const key = c.s.slice(st, c.p);
                if (!key)
                    throw c.err("empty field name");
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
            const row = [];
            while (true) {
                const v = parseValue(c, false);
                if (v === ABSENT)
                    throw c.err("empty matrix cell");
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
    }
    else if (s.startsWith("{}", 1)) {
        mode = 2;
        c.p = 3;
    }
    const fields = parseSpecs(c);
    for (const f of fields) {
        f.prev = undefined;
        f.prevVal = undefined;
    }
    if (mode === 0) {
        while (!c.eof()) {
            c.expect("\n");
            const row = {};
            parseFields(c, fields, row, [false], false);
            yield row;
        }
        return;
    }
    if (mode === 1) {
        if (!c.eof()) {
            c.expect("\n");
            const obj = {};
            parseFields(c, fields, obj, [false], false);
            if (!c.eof())
                throw c.err("unexpected trailing data"); // as Java: nothing may follow the one row
            yield obj;
            return;
        }
        throw c.err("a single-object document ('@=') needs its row");
    }
    // mode 2: keyed
    while (!c.eof()) {
        c.expect("\n");
        if (c.p < c.s.length && c.s.charCodeAt(c.p) <= 32)
            skipWs(c);
        const key = c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, false); // like Java readRaw: ':' is text
        const row = {};
        parseFields(c, fields, row, [true], false);
        yield [key, row];
    }
}
/**
 * Reads a JDogo table ('@' header) from text that arrives in pieces, such as a model's streamed answer or
 * a network response. Call feed() with each piece: it returns the rows completed so far. Call end() once
 * at the end. Rows are read with the same rules as decode(), so decode(wholeText) gives the same rows.
 */
class DocStreamReader {
    constructor(maxDepth = 64, maxCollection = 100000) {
        this.maxDepth = maxDepth;
        this.maxCollection = maxCollection;
        this.buffer = "";
        this.fields = null;
        this.count = 0;
    }
    feed(chunk) {
        this.buffer += chunk;
        const rows = [];
        let nl;
        while ((nl = this.buffer.indexOf("\n")) !== -1) {
            const line = this.buffer.slice(0, nl);
            this.buffer = this.buffer.slice(nl + 1);
            const row = this.line(line);
            if (row)
                rows.push(row);
        }
        return rows;
    }
    end() {
        const rest = this.buffer;
        this.buffer = "";
        const row = this.line(rest);
        if (!row && !this.fields)
            throw new Error("Invalid JDogo document: no '@' table header");
        return row ? [row] : [];
    }
    static async *decodeStream(source, maxDepth = 64, maxCollection = 100000) {
        const reader = new DocStreamReader(maxDepth, maxCollection);
        for await (const chunk of source)
            yield* reader.feed(chunk);
        yield* reader.end();
    }
    line(raw) {
        // Only the line ending is removed: spaces at either end are part of keys and values.
        let line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (!this.fields && line.charCodeAt(0) === 0xfeff)
            line = line.slice(1); // byte-order mark before the header
        if (!line || (!this.fields && /^[ \t]*$/.test(line)))
            return null; // encoders never write a blank row, so this is padding
        if (!this.fields) {
            if (line[0] !== "@")
                throw new Error(`Invalid JDogo header: ${line.slice(0, 80)}`);
            if (/^@(=|\{\}|\[\]|:)/.test(line)) {
                throw new Error("DocStreamReader reads tables ('@' headers) only; use decode() for this document");
            }
            const c = new Cursor(line, this.maxDepth, this.maxCollection);
            c.p = 1;
            const fields = parseSpecs(c);
            if (!c.eof())
                throw c.err("unexpected text after the header");
            for (const f of fields) {
                f.prev = undefined;
                f.prevVal = undefined;
            }
            this.fields = fields;
            return null;
        }
        if (++this.count > this.maxCollection)
            throw new Error("Maximum collection size exceeded");
        const c = new Cursor(line, this.maxDepth, this.maxCollection);
        const row = {};
        parseFields(c, this.fields, row, [false], false);
        if (!c.eof())
            throw c.err("unexpected trailing data in row");
        return row;
    }
}
exports.DocStreamReader = DocStreamReader;
/**
 * Writes a JDogo table one row at a time. Each call returns the text to send (the header comes with the
 * first row). Cells use the same rules as encode(), so every JDogo reader reads the rows back exactly.
 */
class DocStreamWriter {
    constructor() {
        this.names = null;
        this.prev = [];
        this.rowCount = 0;
    }
    header(names) {
        if (this.names)
            throw new Error("Header has already been written");
        if (names.length === 0)
            throw new Error("a table needs at least one column");
        if (new Set(names).size !== names.length)
            throw new Error("column names must be unique");
        this.names = [...names];
        this.prev = names.map(() => NO_VALUE);
        return "@" + names.map(writeKey).join(",");
    }
    row(row) {
        let out = "";
        if (!this.names)
            out = this.header(Object.keys(row));
        const names = this.names;
        const extra = Object.keys(row).filter((k) => !names.includes(k));
        if (extra.length)
            throw new Error(`row has keys that are not columns: ${extra.slice(0, 5).join(", ")}`);
        const cells = names.map((name, i) => {
            if (!Object.prototype.hasOwnProperty.call(row, name) || row[name] === undefined)
                return ""; // absent
            const v = row[name];
            const p = this.prev[i];
            if (p !== NO_VALUE && v !== null && Object.is(v, p) && isRepeatShorter(v))
                return "^";
            this.prev[i] = v;
            return writeInline(v, false, false);
        });
        const line = cells.join(",");
        if (!line)
            throw new Error("a row with none of the columns cannot be written in a one-column table");
        this.rowCount++;
        return out + "\n" + line;
    }
}
exports.DocStreamWriter = DocStreamWriter;
const NO_VALUE = Symbol("no value yet");
/** A '{key=value}' object literal: 1.x writes '=' between key and value, 2.x writes ':'. */
const V1_OBJECT = /\{[^{}:"]*=/;
/** Whether text carries a marker only the 1.x format writes: a '@' header with '|'-separated rows,
 *  a {key=value} object, or the special headers '@', '@empty[]' and '@nulls[n]'. */
function looksV1(text) {
    const s = text.replace(/^[\ufeff \t\r\n]+/, "");
    if (!s.startsWith("@"))
        return false;
    const nl = s.indexOf("\n");
    const first = (nl < 0 ? s : s.slice(0, nl)).replace(/\r$/, "");
    const rest = nl < 0 ? "" : s.slice(nl + 1);
    if (first === "@" || first.startsWith("@empty[]") || first.startsWith("@nulls["))
        return true;
    return rest.includes("|") || V1_OBJECT.test(rest);
}
