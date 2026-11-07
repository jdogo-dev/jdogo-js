/**
 * JDogo Compact Format Encoder and Decoder for TypeScript / JavaScript.
 */
export declare const DEFAULT_MAX_DEPTH = 64;
export declare const DEFAULT_MAX_COLLECTION_SIZE = 100000;
export declare const DEFAULT_MAX_PAYLOAD_BYTES: number;
export declare function escapeValue(val: unknown, depth?: number, maxDepth?: number): string;
export declare function splitRespectingEscapes(s: string, delim: string): string[];
export declare function unescapeValue(token: string, depth?: number, maxDepth?: number): unknown;
export declare function compactEncode(obj: unknown): string;
export declare function compactDecode(text: string, options?: {
    maxDepth?: number;
    maxCollectionSize?: number;
    maxPayloadBytes?: number;
}): unknown;
