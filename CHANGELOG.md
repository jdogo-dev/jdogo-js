# Changelog

All notable changes to the TypeScript / JavaScript implementation. The format itself is versioned in [jdogo-spec](https://github.com/khaledmos3ad/jdogo-spec).

## [Unreleased]

## [2.1.0] - 2026-11-29
Implements spec 2.1.
- `optimize()`: sends JDogo or JSON, whichever costs fewer tokens once the model's instruction is counted, never a lossy format; returns a receipt. `estimateTokens` stays within about 15% of o200k; pass `{ countTokens }` for exact counts.
- `ask()` returns the expression, the rows it used (`rowRefs`) and an independent `check`; `runCompute(expr, data, { withRefs: true })` and `verifyResult` for direct use.
- Reading: text is read as 1.x only when it carries a 1.x marker; other malformed text is an error. A leading byte-order mark is ignored; whitespace between values is ignored, as in JSON.
- Numbers: NaN and Infinity are written as `null`, out-of-range numbers are rejected, as in Java and Python.
- Context sync (experimental): snapshots, deltas and signed envelopes, byte for byte with Java and Python.
- `providers`: run OpenAI and Anthropic tool calls and return the exact SDK messages.
- `optimizePrompt` and `calculateSavings` write 2.x text with the instruction that describes it; 1.x only with mode `"v1"`.
- The npm package ships only `dist`, `bin`, the README and the license (75 kB).

## [2.0.0] - 2026-11-19
The 2.x document format: one header, rows of values, column forms for steps, prefixes, suffixes, constants, dictionaries and nested objects.
