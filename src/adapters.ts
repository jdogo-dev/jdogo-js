/**
 * AI Framework Adapters & Tool Calling Helpers for TypeScript / JavaScript.
 * Compatible with Vercel AI SDK, LangChain.js, LlamaIndex.TS, and generic agentic toolsets.
 */

import { encode as docEncode } from "./doc";
import { compactEncode } from "./compact";
import { typedEncode } from "./typed";
import { generateSchemaCard, COMPUTE_ROUTING_INSTRUCTION } from "./compute";
import { JDOGO_LLM_INSTRUCTION } from "./optimizer";

export interface JDogoToolOptions<TArgs = any, TResult = any> {
  name: string;
  description: string;
  parameters?: any;
  mode?: "doc" | "compact" | "typed" | "schema_card";
  includeInstruction?: boolean;
  execute: (args: TArgs) => Promise<TResult> | TResult;
}

export interface JDogoTool<TArgs = any> {
  name: string;
  description: string;
  parameters?: any;
  execute: (args: TArgs) => Promise<string>;
}

/**
 * Serializes any row array into a hoisted JDogo Schema Card.
 */
export function toSchemaCard(rows: Record<string, any>[]): string {
  return generateSchemaCard(rows);
}

/**
 * Creates an agent-compatible tool definition where the result of execute() is
 * automatically encoded into ultra-compact JDogo format, reducing prompt context overhead.
 */
export function createJDogoTool<TArgs = any, TResult = any>(
  opts: JDogoToolOptions<TArgs, TResult>
): JDogoTool<TArgs> {
  const mode = opts.mode || "doc";
  const includeInstruction = opts.includeInstruction ?? false;

  return {
    name: opts.name,
    description: opts.description,
    parameters: opts.parameters,
    execute: async (args: TArgs): Promise<string> => {
      const raw = await opts.execute(args);

      if (raw === null || raw === undefined) {
        return "";
      }

      let encoded: string;
      if (mode === "schema_card") {
        if (Array.isArray(raw)) {
          encoded = generateSchemaCard(raw);
          if (includeInstruction) {
            encoded = `${COMPUTE_ROUTING_INSTRUCTION}\n${encoded}`;
          }
        } else {
          encoded = String(raw);
        }
      } else if (mode === "compact") {
        encoded = compactEncode(raw);
        if (includeInstruction) {
          encoded = `${JDOGO_LLM_INSTRUCTION}\n${encoded}`;
        }
      } else if (mode === "typed") {
        encoded = typedEncode(raw);
      } else {
        // default "doc" mode
        if (Array.isArray(raw) || typeof raw === "object") {
          encoded = docEncode(raw);
          if (includeInstruction) {
            encoded = `${JDOGO_LLM_INSTRUCTION}\n${encoded}`;
          }
        } else {
          encoded = String(raw);
        }
      }

      return encoded;
    }
  };
}

/**
 * Compresses an array of retrieved documents or structured records into a compact JDogo string.
 */
export function compressDocuments(
  documents: Array<Record<string, any>>,
  options: { mode?: "doc" | "compact" | "typed" | "schema_card"; includeInstruction?: boolean } = {}
): string {
  const mode = options.mode || "compact";
  const includeInstruction = options.includeInstruction ?? true;

  if (!documents || documents.length === 0) {
    return "";
  }

  // Extract pageContent + metadata if LangChain-style Document
  const extracted = documents.map(doc => {
    if (doc && typeof doc === "object" && "pageContent" in doc) {
      return {
        content: doc.pageContent,
        ...(doc.metadata && typeof doc.metadata === "object" ? doc.metadata : {})
      };
    }
    return doc;
  });

  let encoded: string;
  if (mode === "schema_card") {
    encoded = generateSchemaCard(extracted);
    if (includeInstruction) {
      return `${COMPUTE_ROUTING_INSTRUCTION}\n${encoded}`;
    }
    return encoded;
  } else if (mode === "typed") {
    return typedEncode(extracted);
  } else if (mode === "doc") {
    encoded = docEncode(extracted);
  } else {
    encoded = compactEncode(extracted);
  }

  if (includeInstruction) {
    return `${JDOGO_LLM_INSTRUCTION}\n${encoded}`;
  }
  return encoded;
}
