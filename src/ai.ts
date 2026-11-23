/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */

import { compactEncode } from "./compact";
import { typedEncode } from "./typed";
import { encode as docEncode } from "./doc";
import { encodeLegibleKeys, instructionFor, tableRows } from "./legible";
import { estimateTokens } from "./optimizer";

export const STANDARD_JDOGO_SYSTEM_PROMPT = `# FORMAT SPECIFICATION: JDOGO 2.1
To maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.
- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3
- Subsequent data rows provide comma-separated values: val1,val2,val3
- Affixes: col^prefix or col$suffix denote shared text prepended or appended to column values.
- Constants: col=value denotes a constant column omitted from individual rows.
- Complex nested objects or lists use bracketed sub-tuples (a,b) or [sub1;sub2].
- Null values are represented as ~.
When responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.`;

export function getSystemPromptHeader(): string {
  return STANDARD_JDOGO_SYSTEM_PROMPT.trim();
}

export function wrapToolOutput(
  data: unknown,
  maxTokens?: number,
  mode: "compact" | "auto" | "legible" | "doc" | "typed" = "compact",
  includeInstruction: boolean = true
): string {
  if (data === null || data === undefined) {
    return "~";
  }

  let encoded: string;
  if (mode === "auto" || mode === "legible") {
    encoded = encodeLegibleKeys(data);
    if (includeInstruction && typeof data === "object") {
      const instr = instructionFor(encoded);
      const rows = tableRows(encoded);
      const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
      const head = instr ? `${instr}\n\n` : "";
      encoded = `${head}${label}${encoded}`;
    }
  } else if (mode === "doc") {
    encoded = docEncode(data);
  } else if (mode === "typed") {
    encoded = typedEncode(data);
  } else {
    encoded = compactEncode(data);
  }

  if (maxTokens && maxTokens > 0) {
    const est = estimateTokens(encoded);
    if (est > maxTokens) {
      if (Array.isArray(data) && data.length > 1) {
        const ratio = Math.max(1, Math.floor(data.length * (maxTokens / est)));
        const truncated = data.slice(0, ratio);
        let subEnc: string;
        if (mode === "auto" || mode === "legible") {
          subEnc = encodeLegibleKeys(truncated);
          if (includeInstruction) {
            const instr = instructionFor(subEnc);
            const rows = tableRows(subEnc);
            const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
            const head = instr ? `${instr}\n\n` : "";
            subEnc = `${head}${label}${subEnc}`;
          }
        } else if (mode === "doc") {
          subEnc = docEncode(truncated);
        } else if (mode === "typed") {
          subEnc = typedEncode(truncated);
        } else {
          subEnc = compactEncode(truncated);
        }
        return `${subEnc}\n# [TRUNCATED: Showing ${ratio} of ${data.length} records due to token limit]`;
      } else {
        const charLimit = Math.floor(maxTokens * 3.8);
        return encoded.slice(0, charLimit) + "\n# [TRUNCATED: Exceeded token limit]";
      }
    }
  }

  return encoded;
}

export function compressContext(
  contextItems: unknown[],
  mode: "compact" | "auto" | "legible" | "doc" | "typed" = "compact"
): string {
  if (!contextItems || contextItems.length === 0) {
    return "";
  }

  const extracted = contextItems.map((item) => {
    if (typeof item === "object" && item !== null) {
      if ("pageContent" in item) {
        const d: Record<string, unknown> = {
          content: (item as { pageContent: unknown }).pageContent
        };
        if ("metadata" in item && typeof (item as { metadata: unknown }).metadata === "object") {
          Object.assign(d, (item as { metadata: Record<string, unknown> }).metadata);
        }
        return d;
      }
      return item;
    }
    return { text: String(item) };
  });

  if (mode === "auto" || mode === "legible") {
    const body = encodeLegibleKeys(extracted);
    const instr = instructionFor(body);
    const rows = tableRows(body);
    const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
    const head = instr ? `${instr}\n\n` : "";
    return `${head}${label}${body}`;
  }

  let body: string;
  if (mode === "doc") {
    body = docEncode(extracted);
  } else if (mode === "typed") {
    body = typedEncode(extracted);
  } else {
    body = compactEncode(extracted);
  }
  return `${getSystemPromptHeader()}\n\n[CONTEXT DATA]:\n${body}`;
}
