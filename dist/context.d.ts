/** One value as JDogo inline text, readable on its own. */
export declare function encodeValue(value: unknown): string;
/** Reads one inline value; text that is not valid JDogo (older writers) is kept as a string. */
export declare function decodeValue(raw: string): unknown;
/** A written path from its parts: ["a", "b.c"] gives a."b.c". */
export declare function joinPath(parts: string[]): string;
/** The parts of a written path: a."b.c".d gives ["a", "b.c", "d"]. */
export declare function splitPath(path: string): string[];
export interface ContextSnapshot {
    contextId: string;
    tenantId: string;
    version: number;
    timestamp: number;
    state: Record<string, unknown>;
    stateHash: string;
}
export type MutationOp = "set" | "add" | "remove";
export interface DeltaMutation {
    op: MutationOp;
    path: string;
    value?: unknown;
}
export interface ContextDelta {
    contextId: string;
    tenantId: string;
    baseVersion: number;
    targetVersion: number;
    mutations: DeltaMutation[];
}
export declare function snapshot(contextId: string, tenantId: string | null, version: number, timestamp: number, state: Record<string, unknown>): ContextSnapshot;
export declare function createSnapshot(tenantId: string, contextId: string, state: Record<string, unknown>, version?: number, timestamp?: number): ContextSnapshot;
export declare function snapshotToWire(s: ContextSnapshot): string;
export declare function snapshotFromWire(wire: string): ContextSnapshot;
export declare function mutationToWire(m: DeltaMutation): string;
export declare function mutationFromWire(line: string): DeltaMutation;
export declare function deltaToWire(d: ContextDelta): string;
export declare function deltaFromWire(wire: string): ContextDelta;
/** What changed from base to newState, as a delta to version base.version + 1. */
export declare function diff(base: ContextSnapshot, newState: Record<string, unknown>): ContextDelta;
/** The next snapshot. Fails if the delta was made for another version or context. */
export declare function apply(base: ContextSnapshot, delta: ContextDelta): ContextSnapshot;
/** The value at a written path such as cart or user.address.city; undefined when absent. */
export declare function resolve(s: ContextSnapshot, path: string): unknown;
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
/** Wraps a snapshot or delta with its SHA-256 digest and, given a key, an HMAC-SHA256 signature. */
export declare function encodeEnvelope(item: ContextSnapshot | ContextDelta, issuerId: string, key?: Uint8Array | string): string;
export declare function decodeEnvelope(wire: string): ContextEnvelope;
/** True when the payload matches its digest (SHA-256 or SHA-512 only). Integrity, not identity. */
export declare function verifyDigest(env: ContextEnvelope): boolean;
/** True only for a valid HMAC-SHA256 signature under key whose header matches its payload.
 *  An unsigned envelope returns false: a receiver with a key never accepts a stripped signature. */
export declare function verifySignature(env: ContextEnvelope, key: Uint8Array | string): boolean;
/** A text/event-stream frame for a snapshot or delta, as the Java SseEventFormatter writes it. */
export declare function sseEvent(item: ContextSnapshot | ContextDelta): string;
