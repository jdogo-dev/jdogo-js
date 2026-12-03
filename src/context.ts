/**
 * Context sync: versioned snapshots, deltas and signed envelopes.
 *
 * Send state once as a snapshot, then only what changed as a delta. The text is identical to the Java
 * jdogo-context-core module and the Python jdogo.context module, checked by context_vectors.json.
 *
 *   import { context } from "jdogo";
 *   const v1 = context.createSnapshot("acme", "session-42", { user: "ana", step: 1 });
 *   const delta = context.diff(v1, { user: "ana", step: 2, cart: ["sku-1"] });
 *   const wire = context.encodeEnvelope(delta, "billing-svc", key);
 *   const env = context.decodeEnvelope(wire);
 *   if (!context.verifySignature(env, key)) throw new Error("rejected context");
 *   const v2 = context.apply(v1, context.deltaFromWire(env.payload));
 *
 * Hashing and signing use Node's crypto module, loaded only when called.
 */
import { decode as docDecode } from "./doc";
import { encodeValue as docEncodeValue } from "./doc";

declare function require(module: string): any;

const SIMPLE = /^[A-Za-z_$][A-Za-z0-9_$-]*$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,127}$/;

function nodeCrypto(): any {
  if (typeof require !== "function") throw new Error("jdogo context hashing needs Node's crypto module");
  return require("crypto");
}

const sha256Hex = (s: string): string => nodeCrypto().createHash("sha256").update(s, "utf8").digest("hex");
const shaHex = (alg: string, s: string): string => nodeCrypto().createHash(alg).update(s, "utf8").digest("hex");
const hmacSha256 = (key: Uint8Array | string, s: string): Uint8Array =>
  nodeCrypto().createHmac("sha256", key).update(s, "utf8").digest();

function checkId(what: string, id: unknown): string {
  if (typeof id !== "string" || !ID.test(id)) {
    throw new Error(`${what} must be 1-128 letters, digits or . _ @ - (starting with a letter or digit): ${String(id)}`);
  }
  return id;
}

/** One value as JDogo inline text, readable on its own. */
export function encodeValue(value: unknown): string {
  return docEncodeValue(value);
}

/** Reads one inline value; text that is not valid JDogo (older writers) is kept as a string. */
export function decodeValue(raw: string): unknown {
  try {
    return docDecode(raw);
  } catch {
    return raw;
  }
}

const encodeKey = (k: string): string => (SIMPLE.test(k) ? k : JSON.stringify(k));

function closingQuote(s: string, i: number): number {
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === "\\") { j++; continue; }
    if (s[j] === '"') return j;
  }
  throw new Error(`Unclosed quote: ${s}`);
}

function decodeKey(encoded: string): string {
  if (!encoded.startsWith('"')) return encoded;
  const v = docDecode(encoded);
  if (typeof v !== "string") throw new Error(`Bad quoted key: ${encoded}`);
  return v;
}

/** A written path from its parts: ["a", "b.c"] gives a."b.c". */
export function joinPath(parts: string[]): string {
  return parts.map(encodeKey).join(".");
}

/** The parts of a written path: a."b.c".d gives ["a", "b.c", "d"]. */
export function splitPath(path: string): string[] {
  if (!path) throw new Error("Empty path");
  const parts: string[] = [];
  let i = 0;
  const n = path.length;
  for (;;) {
    if (path[i] === '"') {
      const end = closingQuote(path, i);
      parts.push(decodeKey(path.slice(i, end + 1)));
      i = end + 1;
    } else {
      const dot = path.indexOf(".", i);
      const end = dot === -1 ? n : dot;
      if (end === i) throw new Error(`Bad path: ${path}`);
      parts.push(path.slice(i, end));
      i = end;
    }
    if (i === n) return parts;
    if (path[i] !== "." || i + 1 === n) throw new Error(`Bad path: ${path}`);
    i++;
  }
}

function splitEntry(line: string): [string, string] {
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') i = closingQuote(line, i);
    else if (c === "=") {
      if (i < 1) break;
      return [line.slice(0, i), line.slice(i + 1)];
    }
  }
  throw new Error(`Expected key=value: ${line}`);
}

/** Code point order, which is UTF-8 byte order. */
function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = (x[i].codePointAt(0) as number) - (y[i].codePointAt(0) as number);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

function hashEntries(entries: [string, string][]): string {
  const sorted = [...entries].sort((a, b) => compareCodePoints(a[0], b[0]));
  return sha256Hex(sorted.map(([k, v]) => `${k}=${v};`).join(""));
}

function legacyHash(entries: [string, string][]): string {
  const sorted = [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return sha256Hex(sorted.map(([k, v]) => `${k}=${v};`).join(""));
}

const hashState = (state: Record<string, unknown>): string =>
  hashEntries(Object.entries(state).map(([k, v]) => [encodeKey(k), encodeValue(v)]));

function lines(wire: string): string[] {
  if (!wire) throw new Error("Empty context text");
  return wire.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
}

function body(ls: string[]): string[] {
  for (let i = 1; i < ls.length; i++) if (ls[i] === "@end") return ls.slice(1, i);
  throw new Error("Context text is cut short: no @end line");
}

function attr(header: string, name: string): string | undefined {
  const t = header.split(" ");
  for (let i = 0; i < t.length - 1; i++) if (t[i] === name) return t[i + 1];
  return undefined;
}

function intAttr(header: string, name: string): number {
  const v = attr(header, name);
  if (v === undefined || !/^-?\d+$/.test(v)) throw new Error(`Missing or bad ${name} in: ${header}`);
  return Number(v);
}

// ----------------------------------------------------------------- snapshots and deltas

export interface ContextSnapshot {
  contextId: string;
  tenantId: string;
  version: number;
  timestamp: number;
  state: Record<string, unknown>;
  stateHash: string;
}

export type MutationOp = "set" | "add" | "remove";
export interface DeltaMutation { op: MutationOp; path: string; value?: unknown }

export interface ContextDelta {
  contextId: string;
  tenantId: string;
  baseVersion: number;
  targetVersion: number;
  mutations: DeltaMutation[];
}

export function snapshot(contextId: string, tenantId: string | null, version: number, timestamp: number,
                         state: Record<string, unknown>): ContextSnapshot {
  const s = { ...(state || {}) };
  return {
    contextId: checkId("contextId", contextId),
    tenantId: tenantId == null ? "default" : checkId("tenantId", tenantId),
    version, timestamp, state: s, stateHash: hashState(s),
  };
}

export function createSnapshot(tenantId: string, contextId: string, state: Record<string, unknown>,
                               version = 1, timestamp = Date.now()): ContextSnapshot {
  return snapshot(contextId, tenantId, version, timestamp, state);
}

export function snapshotToWire(s: ContextSnapshot): string {
  const out = [`!JDOGO/2 @mode SNAPSHOT @context ${s.contextId} @tenant ${s.tenantId} @version ${s.version} @time ${s.timestamp} @hash ${s.stateHash}`];
  for (const [k, v] of Object.entries(s.state)) out.push(`${encodeKey(k)}=${encodeValue(v)}`);
  out.push("@end");
  return out.join("\n");
}

export function snapshotFromWire(wire: string): ContextSnapshot {
  const ls = lines(wire);
  const header = ls[0];
  if (!header.startsWith("!JDOGO/2 @mode SNAPSHOT")) throw new Error(`Not a JDogo SNAPSHOT: ${header}`);
  const entries = body(ls).map(splitEntry);
  const state: Record<string, unknown> = {};
  for (const [k, v] of entries) state[decodeKey(k)] = decodeValue(v);
  const declared = attr(header, "@hash");
  if (declared && ![hashEntries(entries), legacyHash(entries)].includes(declared.toLowerCase())) {
    throw new Error(`Snapshot ${attr(header, "@context")} v${attr(header, "@version")} failed its state hash check`);
  }
  return snapshot(attr(header, "@context") as string, attr(header, "@tenant") ?? null,
    intAttr(header, "@version"), intAttr(header, "@time"), state);
}

export function mutationToWire(m: DeltaMutation): string {
  if (m.op === "remove") return "-" + m.path;
  return (m.op === "set" ? "~" : "+") + m.path + "=" + encodeValue(m.value);
}

export function mutationFromWire(line: string): DeltaMutation {
  if (line.length < 2 || !"~+-".includes(line[0])) throw new Error(`Invalid delta line: ${line}`);
  const rest = line.slice(1);
  if (line[0] === "-") { splitPath(rest); return { op: "remove", path: rest }; }
  const [path, raw] = splitEntry(rest);
  splitPath(path);
  return { op: line[0] === "~" ? "set" : "add", path, value: decodeValue(raw) };
}

export function deltaToWire(d: ContextDelta): string {
  const out = [`!JDOGO/2 @mode DELTA @context ${d.contextId} @tenant ${d.tenantId} @base ${d.baseVersion} @version ${d.targetVersion}`];
  for (const m of d.mutations) out.push(mutationToWire(m));
  out.push("@end");
  return out.join("\n");
}

export function deltaFromWire(wire: string): ContextDelta {
  const ls = lines(wire);
  const header = ls[0];
  if (!header.startsWith("!JDOGO/2 @mode DELTA")) throw new Error(`Not a JDogo DELTA: ${header}`);
  const tenant = attr(header, "@tenant");
  return {
    contextId: checkId("contextId", attr(header, "@context")),
    tenantId: tenant == null ? "default" : checkId("tenantId", tenant),
    baseVersion: intAttr(header, "@base"),
    targetVersion: intAttr(header, "@version"),
    mutations: body(ls).map(mutationFromWire),
  };
}

// ----------------------------------------------------------------- engine

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function diffInto(prefix: string, oldS: Record<string, unknown>, newS: Record<string, unknown>, out: DeltaMutation[]): void {
  const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  for (const [k, nv] of Object.entries(newS)) {
    const path = prefix ? `${prefix}.${encodeKey(k)}` : encodeKey(k);
    if (!has(oldS, k)) { out.push({ op: "add", path, value: nv }); continue; }
    const ov = oldS[k];
    if (isObj(ov) && isObj(nv)) diffInto(path, ov, nv, out);
    else if (encodeValue(ov) !== encodeValue(nv)) out.push({ op: "set", path, value: nv });
  }
  for (const k of Object.keys(oldS)) {
    if (!has(newS, k)) out.push({ op: "remove", path: prefix ? `${prefix}.${encodeKey(k)}` : encodeKey(k) });
  }
}

/** What changed from base to newState, as a delta to version base.version + 1. */
export function diff(base: ContextSnapshot, newState: Record<string, unknown>): ContextDelta {
  const mutations: DeltaMutation[] = [];
  diffInto("", base.state, newState || {}, mutations);
  return { contextId: base.contextId, tenantId: base.tenantId, baseVersion: base.version, targetVersion: base.version + 1, mutations };
}

const deepCopy = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(deepCopy) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepCopy(x)])) : v;

/** The next snapshot. Fails if the delta was made for another version or context. */
export function apply(base: ContextSnapshot, delta: ContextDelta): ContextSnapshot {
  if (delta.baseVersion !== base.version) {
    throw new Error(`Delta base version mismatch: snapshot is v${base.version}, delta applies to v${delta.baseVersion}`);
  }
  if (delta.contextId !== base.contextId || delta.tenantId !== base.tenantId) throw new Error("Delta is for another context");
  const state = deepCopy(base.state) as Record<string, unknown>;
  for (const m of delta.mutations) {
    const parts = splitPath(m.path);
    let cur = state;
    for (const p of parts.slice(0, -1)) {
      if (!isObj(cur[p])) cur[p] = {};
      cur = cur[p] as Record<string, unknown>;
    }
    const leaf = parts[parts.length - 1];
    if (m.op === "remove") delete cur[leaf];
    else cur[leaf] = m.value;
  }
  return snapshot(base.contextId, base.tenantId, delta.targetVersion, Date.now(), state);
}

/** The value at a written path such as cart or user.address.city; undefined when absent. */
export function resolve(s: ContextSnapshot, path: string): unknown {
  let cur: unknown = s.state;
  for (const p of splitPath(path.startsWith("@use ") ? path.slice(5).trim() : path)) {
    if (!isObj(cur)) return undefined;
    cur = cur[p];
  }
  return cur;
}

// ----------------------------------------------------------------- envelopes

export interface ContextEnvelope {
  contextId: string;
  tenantId: string;
  version: number;
  digestAlgorithm: string;
  payloadDigest: string;
  issuerId?: string;
  signatureAlgorithm?: string;
  signature?: string;
  payload: string;
}

const isSnapshot = (x: ContextSnapshot | ContextDelta): x is ContextSnapshot => "stateHash" in x;

const b64 = (bytes: Uint8Array): string => {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
};

/** Wraps a snapshot or delta with its SHA-256 digest and, given a key, an HMAC-SHA256 signature. */
export function encodeEnvelope(item: ContextSnapshot | ContextDelta, issuerId: string, key?: Uint8Array | string): string {
  const payload = isSnapshot(item) ? snapshotToWire(item) : deltaToWire(item);
  const version = isSnapshot(item) ? item.version : item.targetVersion;
  const out = [`!JDOGO/2 @mode ENVELOPE @context ${item.contextId} @tenant ${item.tenantId} @version ${version}`,
    "@digest SHA-256:" + sha256Hex(payload)];
  if (key !== undefined) out.push(`@signature HMAC-SHA256:${issuerId}:${b64(hmacSha256(key, payload))}`);
  out.push("---", payload);
  return out.join("\n");
}

export function decodeEnvelope(wire: string): ContextEnvelope {
  if (!wire || !wire.trim()) throw new Error("Empty envelope");
  let ctx: string | undefined, tenant = "default", version = 0;
  let digAlg = "SHA-256", digest: string | undefined, issuer: string | undefined, sigAlg: string | undefined, sig: string | undefined;
  let payload: string[] | null = null;
  for (const ln of lines(wire)) {
    if (payload) { payload.push(ln); continue; }
    if (ln.trim() === "---") { payload = []; continue; }
    if (ln.startsWith("!JDOGO/")) {
      const t = ln.split(/\s+/);
      for (let i = 1; i < t.length - 1; i++) {
        if (t[i] === "@context") ctx = t[i + 1];
        else if (t[i] === "@tenant") tenant = t[i + 1];
        else if (t[i] === "@version" || t[i] === "@v") version = Number(t[i + 1]);
      }
    } else if (ln.startsWith("@digest")) {
      const c = ln.slice(7).trim(), i = c.indexOf(":");
      if (i > 0) { digAlg = c.slice(0, i).trim(); digest = c.slice(i + 1).trim(); }
    } else if (ln.startsWith("@signature")) {
      const c = ln.slice(10).trim(), f = c.indexOf(":"), l = c.lastIndexOf(":");
      if (f > 0 && l > f) { sigAlg = c.slice(0, f).trim(); issuer = c.slice(f + 1, l).trim(); sig = c.slice(l + 1).trim(); }
    }
  }
  if (ctx === undefined) throw new Error("Envelope missing @context");
  if (digest === undefined) throw new Error("Envelope missing @digest");
  return { contextId: ctx, tenantId: tenant, version, digestAlgorithm: digAlg, payloadDigest: digest,
    issuerId: issuer, signatureAlgorithm: sigAlg, signature: sig, payload: (payload || []).join("\n") };
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** True when the payload matches its digest (SHA-256 or SHA-512 only). Integrity, not identity. */
export function verifyDigest(env: ContextEnvelope): boolean {
  const alg = (env.digestAlgorithm || "").toUpperCase();
  if ((alg !== "SHA-256" && alg !== "SHA-512") || !env.payloadDigest) return false;
  return safeEqual(shaHex(alg === "SHA-256" ? "sha256" : "sha512", env.payload), env.payloadDigest.toLowerCase());
}

/** True only for a valid HMAC-SHA256 signature under key whose header matches its payload.
 *  An unsigned envelope returns false: a receiver with a key never accepts a stripped signature. */
export function verifySignature(env: ContextEnvelope, key: Uint8Array | string): boolean {
  if (key === undefined || key === null) throw new Error("key required; for integrity only, call verifyDigest");
  if (!verifyDigest(env) || !env.signature || (env.signatureAlgorithm || "").toUpperCase() !== "HMAC-SHA256") return false;
  const first = env.payload.split("\n", 1)[0];
  if (!first.startsWith("!JDOGO/2 @mode SNAPSHOT") && !first.startsWith("!JDOGO/2 @mode DELTA")) return false;
  if (attr(first, "@context") !== env.contextId || attr(first, "@tenant") !== env.tenantId
      || attr(first, "@version") !== String(env.version)) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(env.signature)) return false;
  return safeEqual(b64(hmacSha256(key, env.payload)), env.signature);
}

/** A text/event-stream frame for a snapshot or delta, as the Java SseEventFormatter writes it. */
export function sseEvent(item: ContextSnapshot | ContextDelta): string {
  const snap = isSnapshot(item);
  const wire = snap ? snapshotToWire(item) : deltaToWire(item);
  const version = snap ? item.version : item.targetVersion;
  const data = wire.split("\n").map((l) => `data: ${l}\n`).join("");
  return `event: ${snap ? "SNAPSHOT_PUBLISHED" : "DELTA_PUBLISHED"}\nid: ${item.tenantId}:${item.contextId}:${version}\n${data}\n`;
}

// ----------------------------------------------------------------- the model view

/** Explains formatForModel's text to a model; put it before the context in a prompt. */
export const CONTEXT_MODEL_INSTRUCTION =
  "Context: the SNAPSHOT lists the state, one field = value per line (objects in {}, lists in [], ~ inside them is " +
  "null). Each DELTA after it is applied in order: 'add path = value' adds a field, 'set path = value' replaces it, " +
  "'remove path' deletes it; a path names nested fields with dots, and null means the value is null.";

/**
 * Snapshots and deltas for a model to read: the same content as the wire format, without the hashes, digests,
 * tenant and timestamps a model never needs, and with operations as words. In the wire form '~' marks both a
 * replacement and a null ('~eta=~'), which a model can read as "unchanged". Not a wire format: it cannot be
 * decoded or verified. Byte-identical to the Python and Java SDKs.
 */
export function formatForModel(items: Array<ContextSnapshot | ContextDelta>): string {
  const val = (v: unknown): string => (v === null || v === undefined ? "null" : encodeValue(v));
  const out: string[] = [];
  for (const it of items) {
    if ("state" in it) {
      out.push(`SNAPSHOT v${it.version}`);
      for (const [k, v] of Object.entries(it.state)) out.push(`${encodeKey(k)} = ${val(v)}`);
    } else {
      out.push(`DELTA v${it.baseVersion} -> v${it.targetVersion}`);
      for (const m of it.mutations) {
        out.push(m.op === "remove" ? `remove ${m.path}` : `${m.op === "add" ? "add" : "set"} ${m.path} = ${val(m.value)}`);
      }
    }
  }
  return out.join("\n");
}
