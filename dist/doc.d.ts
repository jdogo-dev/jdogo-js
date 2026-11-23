/**
 * JDogo 2.0 Document Codec for TypeScript / JavaScript.
 *
 * Lossless, order-preserving encoding of generic JSON-like trees
 * (objects, arrays, strings, numbers, booleans, null).
 * Matches com.jdogo.core.doc.DocCodec in Java byte-for-byte.
 */
export declare function encode(v: unknown): string;
export declare function decode(text: string, maxDepth?: number, maxCollection?: number): unknown;
export declare function iterDecode(text: string, maxDepth?: number): Generator<unknown>;
