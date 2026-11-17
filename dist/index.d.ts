/**
 * JDogo TypeScript / JavaScript SDK
 * Ultra-compact, LLM-optimized serialization format.
 */
export * from "./compact";
export * from "./typed";
export * from "./optimizer";
export * from "./streaming";
export * from "./vercel";
export declare function stringify(obj: unknown, mode?: "compact" | "typed"): string;
export declare function parse(text: string): unknown;
