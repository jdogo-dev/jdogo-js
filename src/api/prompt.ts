/**
 * "jdogo/prompt": helpers for putting JDogo into prompts: the instruction a model needs for a given text,
 * the measured prompt layout, a token estimate, and wrappers for tool output and retrieved context.
 *
 * Stability: beta. Names and signatures may change in a minor release; each change is in the release notes.
 * optimize() from "jdogo" covers the common case.
 */
export { instructionFor, formatPrompt, isPlainTable, encodeLegibleKeysDense as encodeDense, encodeLegibleVerbatim as encodeVerbatim } from "../legible";
export { estimateTokens } from "../optimizer";
export { STANDARD_JDOGO_SYSTEM_PROMPT, getSystemPromptHeader, wrapToolOutput, compressContext } from "../ai";
