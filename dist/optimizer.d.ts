/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */
export declare const JDOGO_LLM_INSTRUCTION: string;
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
export declare function calculateSavings(jsonData: unknown, mode?: "compact" | "typed"): SavingsReport;
export declare function optimizePrompt(prompt: string, data: unknown, placeholder?: string, includeInstruction?: boolean, mode?: "compact" | "typed"): string;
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
export declare function _encodeToon(data: unknown): string;
export declare function optimize(data: unknown, options?: {
    mode?: "compact" | "typed" | "v1";
    instructionTokens?: number;
}): OptimizationResult;
