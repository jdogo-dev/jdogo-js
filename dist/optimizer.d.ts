/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */
/** Describes the old 1.x pipe format. 2.x text is described by instructionFor(text); the helpers below use it unless mode is "v1". */
export declare const JDOGO_LLM_INSTRUCTION: string;
/**
 * Token estimate without a tokenizer, within about 15% of o200k on JSON and JDogo.
 * Words count one token per 6 letters (a leading space joins the word), digits one per 3,
 * punctuation runs one per 4 characters (so JSON's '":"' is one), whitespace runs one.
 * Same rule as Python's approx_tokens.
 */
export declare function estimateTokens(text: string): number;
export interface SavingsReport {
    jsonBytes: number;
    jdogoBytes: number;
    jsonTokens: number;
    jdogoTokens: number;
    byteReductionPct: number;
    tokenReductionPct: number;
    measurementMethod: "ESTIMATED_HEURISTIC";
    jdogoPayload: string;
}
type HelperMode = "compact" | "typed" | "v1";
export declare function calculateSavings(jsonData: unknown, mode?: HelperMode): SavingsReport;
export declare function optimizePrompt(prompt: string, data: unknown, placeholder?: string, includeInstruction?: boolean, mode?: HelperMode): string;
export interface CandidateFormat {
    format: string;
    tokens: number;
}
export interface OptimizationReceipt {
    chosen: string;
    reason: string;
    tokenizer: string;
    candidates: CandidateFormat[];
    instructionTokens: number;
    savedTokens: number;
    savedPercent: number;
    fallback: string | null;
    encodeMs: number;
}
export interface OptimizationResult {
    text: string;
    receipt: OptimizationReceipt;
}
export interface OptimizeOptions {
    /** JDogo form to try: "compact" (default), "readable" or "typed". */
    mode?: "compact" | "readable" | "typed";
    /** A real tokenizer, e.g. from js-tiktoken. Without one, tokens are estimated (estimateTokens). */
    countTokens?: (text: string) => number;
    /** Name shown in the receipt for countTokens, e.g. "o200k_base". */
    tokenizer?: string;
}
export declare const REASON_FEWEST = "fewest tokens";
export declare const REASON_INSTRUCTION = "instruction costs more than it saves";
export declare const REASON_JSON_SMALLER = "json has fewer tokens";
export declare const REASON_NO_LOSSLESS = "no other format round-trips";
/**
 * Return the cheaper of JDogo and JSON for sending data to a model, with a receipt.
 *
 * JDogo is charged its text plus the instruction a model needs to read it (instructionFor), so it is
 * chosen only when it costs fewer tokens overall; otherwise the result is compact JSON, which every
 * JDogo reader also accepts. JDogo is only offered if it decodes back to the data. Same fields and
 * reasons as Python's jdogo.optimize and Java's OptimizedPayload.receipt().
 */
export declare function optimize(data: unknown, options?: OptimizeOptions): OptimizationResult;
export {};
