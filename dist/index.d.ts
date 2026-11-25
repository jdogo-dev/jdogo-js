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
export { encode as docEncode, decode as docDecode, iterDecode as iterDocDecode } from "./doc";
export declare function stringify(obj: unknown, mode?: "compact" | "typed"): string;
export declare function parse(text: string): unknown;
export declare function toColumnar(text: string): Record<string, unknown[]>;
export declare const JDogo: {
    encode: (obj: unknown, mode?: "compact" | "typed") => string;
    decode: (text: string) => unknown;
    toColumnar: typeof toColumnar;
    stringify: typeof stringify;
    parse: typeof parse;
};
export * as legible from "./legible";
export { encodeLegibleKeys, encodeLegibleKeysDense, instructionFor, formatPrompt, isPlainTable } from "./legible";
