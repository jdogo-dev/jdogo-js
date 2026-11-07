/**
 * JDogo Compact Format Encoder and Decoder for TypeScript / JavaScript.
 */
export declare function escapeValue(val: unknown): string;
export declare function splitRespectingEscapes(s: string, delim: string): string[];
export declare function unescapeValue(token: string): unknown;
export declare function compactEncode(obj: unknown): string;
export declare function compactDecode(text: string): unknown;
