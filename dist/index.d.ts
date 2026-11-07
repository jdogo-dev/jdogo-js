export declare function escapeValue(val: unknown): string;
export declare function splitRespectingEscapes(s: string, delim: string): string[];
export declare function unescapeValue(token: string): unknown;
export declare function compactEncode(obj: unknown): string;
export declare function compactDecode(text: string): unknown;

export declare function inferType(val: unknown): string;
export declare function typedEncode(obj: unknown): string;
export declare function typedDecode(text: string): unknown;

export declare const JDOGO_LLM_INSTRUCTION: string;
export declare function estimateTokens(text: string): number;
export interface SavingsReport {
  jsonBytes: number;
  jdogoBytes: number;
  jsonTokens: number;
  jdogoTokens: number;
  byteReductionPct: number;
  tokenReductionPct: number;
  jdogoPayload: string;
}
export declare function calculateSavings(jsonData: unknown, mode?: "compact" | "typed"): SavingsReport;
export declare function optimizePrompt(
  prompt: string,
  data: unknown,
  placeholder?: string,
  includeInstruction?: boolean,
  mode?: "compact" | "typed"
): string;

export declare function stringify(obj: unknown, mode?: "compact" | "typed"): string;
export declare function parse(text: string): unknown;
