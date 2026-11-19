/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */

import { compactEncode } from "./compact";
import { typedEncode } from "./typed";
import { estimateTokens } from "./optimizer";

export const STANDARD_JDOGO_SYSTEM_PROMPT = `# FORMAT SPECIFICATION: JDOGO
To maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.
- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3
- Subsequent data rows provide values separated by pipe delimiters: val1|val2|val3
- Complex nested objects or lists use bracketed sub-tuples [key:val,key2:val2] or standard delimiters.
- Null values are represented as ~ or null.
- Escapes: literal pipes \\| and newlines \\n.
When responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.`;

export function getSystemPromptHeader(): string {
  return STANDARD_JDOGO_SYSTEM_PROMPT.trim();
}

export function wrapToolOutput(
  data: unknown,
  maxTokens?: number,
  mode: "compact" | "typed" = "compact"
): string {
  if (data === null || data === undefined) {
    return "~";
  }

  let encoded = mode === "typed" ? typedEncode(data) : compactEncode(data);

  if (maxTokens && maxTokens > 0) {
    const est = estimateTokens(encoded);
    if (est > maxTokens) {
      if (Array.isArray(data) && data.length > 1) {
        const ratio = Math.max(1, Math.floor(data.length * (maxTokens / est)));
        const truncated = data.slice(0, ratio);
        const subEnc = mode === "typed" ? typedEncode(truncated) : compactEncode(truncated);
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
  mode: "compact" | "typed" = "compact"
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

  const body = mode === "typed" ? typedEncode(extracted) : compactEncode(extracted);
  return `${getSystemPromptHeader()}\n\n[CONTEXT DATA]:\n${body}`;
}
