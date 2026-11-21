/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */

import { compactEncode } from "./compact";
import { typedEncode } from "./typed";

export const JDOGO_LLM_INSTRUCTION =
  "You are processing data formatted using JDogo (an ultra-compact tabular data format). " +
  "Lines starting with '@' denote field column headers separated by commas. " +
  "Subsequent rows contain values separated by '|'. Null values are represented by '~' or 'null'.";

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.floor(text.length / 3.8));
}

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

export function calculateSavings(jsonData: unknown, mode: "compact" | "typed" = "compact"): SavingsReport {
  const jsonStr = typeof jsonData === "string" ? jsonData : JSON.stringify(jsonData);
  const obj = typeof jsonData === "string" ? JSON.parse(jsonData) : jsonData;

  const jdogoStr = mode === "compact" ? compactEncode(obj) : typedEncode(obj);

  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(jsonStr).length;
  const jdogoBytes = encoder.encode(jdogoStr).length;

  const jsonTokens = estimateTokens(jsonStr);
  const jdogoTokens = estimateTokens(jdogoStr);

  const byteReductionPct = Number((((jsonBytes - jdogoBytes) / Math.max(1, jsonBytes)) * 100).toFixed(2));
  const tokenReductionPct = Number((((jsonTokens - jdogoTokens) / Math.max(1, jsonTokens)) * 100).toFixed(2));

  return {
    jsonBytes,
    jdogoBytes,
    jsonTokens,
    jdogoTokens,
    byteReductionPct,
    tokenReductionPct,
    measurementMethod: "ESTIMATED_HEURISTIC",
    jdogoPayload: jdogoStr
  };
}

export function optimizePrompt(
  prompt: string,
  data: unknown,
  placeholder: string = "{{data}}",
  includeInstruction: boolean = true,
  mode: "compact" | "typed" = "compact"
): string {
  const jdogoStr = mode === "compact" ? compactEncode(data) : typedEncode(data);
  let formatted = prompt.replace(placeholder, jdogoStr);
  if (includeInstruction && !formatted.includes(JDOGO_LLM_INSTRUCTION)) {
    formatted = `${JDOGO_LLM_INSTRUCTION}\n\n${formatted}`;
  }
  return formatted;
}
