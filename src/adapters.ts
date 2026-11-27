/**
 * AI Framework Adapters & Tool Calling Helpers for TypeScript / JavaScript.
 * Compatible with Vercel AI SDK, LangChain.js, LlamaIndex.TS, and generic agentic toolsets.
 */

import { encode as docEncode } from "./doc";
import { compactEncode } from "./compact";
import { typedEncode } from "./typed";
import { generateSchemaCard, COMPUTE_ROUTING_INSTRUCTION } from "./compute";
import { JDOGO_LLM_INSTRUCTION } from "./optimizer";
import { encodeLegibleKeys, instructionFor } from "./legible";

/** Describes the 2.x document for models that read it (JDOGO_LLM_INSTRUCTION describes the old pipe format). */
export const DOC_INSTRUCTION =
  "Data is in JDogo: the first line, after '@', names the columns; each following line is one row with " +
  "comma-separated cells in that order. '~' is null. 'col=V' in the header means every row has value V.";

export interface JDogoToolOptions<TArgs = any, TResult = any> {
  name: string;
  description: string;
  parameters?: any;
  mode?: "doc" | "compact" | "typed" | "schema_card" | "auto" | "v1";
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
      } else if (mode === "v1") {
        encoded = compactEncode(raw); // the old pipe format, only when asked for
        if (includeInstruction) {
          encoded = `${JDOGO_LLM_INSTRUCTION}\n${encoded}`;
        }
      } else if (mode === "auto") {
        encoded = encodeLegibleKeys(raw);
        const instr = includeInstruction ? instructionFor(encoded) : "";
        if (instr) encoded = `${instr}\n${encoded}`;
      } else if (mode === "typed") {
        encoded = typedEncode(raw);
      } else {
        // "doc" (default) and "compact": the lossless 2.x document
        if (Array.isArray(raw) || typeof raw === "object") {
          encoded = docEncode(raw);
          if (includeInstruction) {
            encoded = `${DOC_INSTRUCTION}\n${encoded}`;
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
  options: { mode?: "doc" | "compact" | "typed" | "schema_card" | "auto" | "v1"; includeInstruction?: boolean } = {}
): string {
  const mode = options.mode || "auto";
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
  } else if (mode === "auto") {
    // The prompt layout measured in live model runs, with its own instruction
    encoded = encodeLegibleKeys(extracted);
    const instr = includeInstruction ? instructionFor(encoded) : "";
    return instr ? `${instr}\n${encoded}` : encoded;
  } else if (mode === "v1") {
    encoded = compactEncode(extracted);
    return includeInstruction ? `${JDOGO_LLM_INSTRUCTION}\n${encoded}` : encoded;
  } else {
    encoded = docEncode(extracted); // "doc" and "compact": the lossless 2.x document
  }

  if (includeInstruction) {
    return `${DOC_INSTRUCTION}\n${encoded}`;
  }
  return encoded;
}
