/**
 * JDogo TypeScript / JavaScript SDK
 * Ultra-compact, LLM-optimized serialization format.
 */
export * from "./compact";
export * from "./typed";
export * from "./optimizer";
export * from "./streaming";
export * from "./vercel";
export * from "./ai";
export * from "./compute";
export * from "./middleware";
export * from "./adapters";
export * from "./cli";
export * as doc from "./doc";
export * as context from "./context";
export * as providers from "./providers";
export { encode as docEncode, decode as docDecode, iterDecode as iterDocDecode, DocStreamReader, DocStreamWriter, looksV1 } from "./doc";
/**
 * Readable JDogo: full key names and full values, with no deltas, hoisted prefixes or ditto marks.
 * Larger than docEncode, but easy to read in logs. Decode it with docDecode. Same output as the
 * Java (DocCodec.encodeLegibleKeys) and Python (encode_readable) SDKs.
 */
export declare function encodeReadable(obj: unknown): string;
export declare const MAX_DEPTH = 64;
export type StringifyMode = "compact" | "typed" | "readable" | "v1";
/**
 * Serialize to JDogo text. "compact" (default) is the lossless document format, the same text as
 * docEncode and Java's DocCodec.encode. "v1" writes the older 1.x pipe-delimited format, kept only
 * for systems that still read it; it is not lossless.
 */
export declare function stringify(obj: unknown, mode?: StringifyMode): string;
/**
 * Parse JDogo text. format "auto" (default) reads typed (!JDOGO/2) and document text, and falls
 * back to the 1.x reader when the text is not a valid document, so older text still parses.
 */
/** Reads a 2.x document (which includes any JSON) or typed text. Text written by 1.x still loads: when it is
 *  not a valid document and carries a 1.x marker ('|'-separated rows), the 1.x reader is used. Anything
 *  else that does not parse throws; it is never turned into made-up values. */
export declare function parse(text: string, format?: "auto" | "doc" | "v1"): unknown;
/** The reading rule parse() and the HTTP middleware share. */
export declare function readAuto(text: string): unknown;
export declare function toColumnar(text: string): Record<string, unknown[]>;
export declare const encode: (obj: unknown, mode?: StringifyMode) => string;
export declare const decode: (text: string, format?: "auto" | "doc" | "v1") => unknown;
export declare const JDogo: {
    encode: (obj: unknown, mode?: StringifyMode) => string;
    decode: (text: string, format?: "auto" | "doc" | "v1") => unknown;
    toColumnar: typeof toColumnar;
    stringify: typeof stringify;
    parse: typeof parse;
};
export * as legible from "./legible";
export { encodeLegibleKeys, encodeLegibleKeysDense, instructionFor, formatPrompt, isPlainTable } from "./legible";
