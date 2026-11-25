/**
 * Universal JDogo Command Line Interface (CLI) in TypeScript / Node.js.
 */

declare const process: any;
declare function require(module: string): any;

const fs = typeof require !== "undefined" ? require("fs") : null;
const path = typeof require !== "undefined" ? require("path") : null;

import { compactEncode, compactDecode } from "./compact";
import { typedEncode, typedDecode } from "./typed";
import { encode as docEncode, decode as docDecode } from "./doc";
import { estimateTokens } from "./optimizer";
import { generateSchemaCard, runCompute } from "./compute";

export const CLI_VERSION = "2.0.0";

function readInput(filePath?: string): string {
  if (!filePath || filePath === "-") {
    return fs.readFileSync(0, "utf-8");
  }
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Input file not found: ${filePath}`);
  }
  return fs.readFileSync(resolved, "utf-8");
}

function writeOutput(content: string, outPath?: string): void {
  if (!outPath || outPath === "-") {
    process.stdout.write(content);
    if (!content.endsWith("\n")) {
      process.stdout.write("\n");
    }
  } else {
    const resolved = path.resolve(process.cwd(), outPath);
    fs.writeFileSync(resolved, content, "utf-8");
  }
}

function parseData(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    const trimmed = raw.trim();
    if (trimmed.startsWith("!JDOGO/2")) {
      return typedDecode(trimmed);
    }
    return compactDecode(trimmed);
  }
}

export function runCli(args: string[]): number {
  if (args.length === 0 || args.includes("-h") || args.includes("--help") || args[0] === "help") {
    printHelp();
    return 0;
  }

  if (args.includes("-v") || args.includes("--version")) {
    console.log(`JDogo CLI v${CLI_VERSION} (Node.js)`);
    return 0;
  }

  const cmd = args[0].toLowerCase();
  const rest = args.slice(1);

  try {
    switch (cmd) {
      case "compact":
        return executeCompact(rest);
      case "decode":
        return executeDecode(rest);
      case "stats":
        return executeStats(rest);
      case "diff":
        return executeDiff(rest);
      case "schemacard":
        return executeSchemaCard(rest);
      case "eval":
        return executeEval(rest);
      case "gbnf":
        return executeGbnf(rest);
      default:
        console.error(`Unknown command: ${cmd}`);
        printHelp();
        return 1;
    }
  } catch (err: any) {
    console.error(`Error: ${err.message}`);
    return 1;
  }
}

function executeCompact(args: string[]): number {
  let file: string | undefined;
  let out: string | undefined;
  let mode: "compact" | "typed" | "doc" = "compact";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-o" || args[i] === "--output") {
      out = args[++i];
    } else if (args[i] === "-m" || args[i] === "--mode") {
      mode = args[++i] as any;
    } else if (!file) {
      file = args[i];
    }
  }

  const raw = readInput(file);
  const data = parseData(raw);

  let encoded = "";
  if (mode === "typed") {
    encoded = typedEncode(data);
  } else if (mode === "doc") {
    encoded = docEncode(data);
  } else {
    encoded = compactEncode(data);
  }

  writeOutput(encoded, out);
  return 0;
}

function executeDecode(args: string[]): number {
  let file: string | undefined;
  let out: string | undefined;
  let indent = 2;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-o" || args[i] === "--output") {
      out = args[++i];
    } else if (args[i] === "--indent") {
      indent = parseInt(args[++i], 10);
    } else if (!file) {
      file = args[i];
    }
  }

  const raw = readInput(file);
  const trimmed = raw.trim();
  const data = trimmed.startsWith("!JDOGO/2") ? typedDecode(trimmed) : compactDecode(trimmed);
  const jsonStr = JSON.stringify(data, null, indent);
  writeOutput(jsonStr, out);
  return 0;
}

function executeStats(args: string[]): number {
  const file = args[0];
  const raw = readInput(file);
  const data = parseData(raw);

  const jsonStr = JSON.stringify(data, null, 2);
  const compactStr = compactEncode(data);
  const typedStr = typedEncode(data);

  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(jsonStr).length;
  const compactBytes = encoder.encode(compactStr).length;
  const typedBytes = encoder.encode(typedStr).length;

  const jsonTokens = estimateTokens(jsonStr);
  const compactTokens = estimateTokens(compactStr);
  const typedTokens = estimateTokens(typedStr);

  const compTokSav = (((jsonTokens - compactTokens) / Math.max(1, jsonTokens)) * 100).toFixed(1);
  const typedTokSav = (((jsonTokens - typedTokens) / Math.max(1, jsonTokens)) * 100).toFixed(1);

  const tokDiff = jsonTokens - compactTokens;
  const usdSaved100k = ((tokDiff * 100000 * 2.5) / 1000000) * 12;
  const usdSaved1m = ((tokDiff * 1000000 * 2.5) / 1000000) * 12;

  console.log("=".repeat(66));
  console.log("                JDOGO EFFICIENCY & SAVINGS REPORT                 ");
  console.log("=".repeat(66));
  console.log(` Target File       : ${file || "<stdin>"}`);
  console.log(` Record Count      : ${Array.isArray(data) ? data.length : 1}`);
  console.log("-".repeat(66));
  console.log(` ${"Format".padEnd(16)} | ${"Bytes".padEnd(10)} | ${"Tokens (est)".padEnd(14)} | ${"Savings %".padEnd(12)}`);
  console.log("-".repeat(66));
  console.log(` ${"JSON (indented)".padEnd(16)} | ${String(jsonBytes).padEnd(10)} | ${String(jsonTokens).padEnd(14)} | ${"0.0%".padEnd(12)}`);
  console.log(` ${"JDogo Typed".padEnd(16)} | ${String(typedBytes).padEnd(10)} | ${String(typedTokens).padEnd(14)} | ${`${typedTokSav}% tok`.padEnd(12)}`);
  console.log(` ${"JDogo Compact".padEnd(16)} | ${String(compactBytes).padEnd(10)} | ${String(compactTokens).padEnd(14)} | ${`${compTokSav}% tok`.padEnd(12)}`);
  console.log("=".repeat(66));
  console.log(" PROJECTED ANNUAL LLM INFERENCE COST REDUCTION (at $2.50/M tokens):");
  console.log(`  • At 100,000 requests/mo  : $${usdSaved100k.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / year`);
  console.log(`  • At 1,000,000 requests/mo: $${usdSaved1m.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / year`);
  console.log("=".repeat(66));
  return 0;
}

function executeDiff(args: string[]): number {
  if (args.length < 2) {
    console.error("Usage: jdogo diff <file1> <file2>");
    return 1;
  }
  const f1 = args[0];
  const f2 = args[1];

  const d1 = parseData(readInput(f1));
  const d2 = parseData(readInput(f2));

  console.log(`Comparing File 1 [${f1}] and File 2 [${f2}]...`);

  if (Array.isArray(d1) && Array.isArray(d2)) {
    console.log(`Row count: File 1 has ${d1.length} rows, File 2 has ${d2.length} rows`);
    if (JSON.stringify(d1) === JSON.stringify(d2)) {
      console.log("Status: 100% IDENTICAL content.");
      return 0;
    } else {
      console.log("Status: Structural differences detected in row contents.");
      return 1;
    }
  }

  if (JSON.stringify(d1) === JSON.stringify(d2)) {
    console.log("Status: 100% IDENTICAL content.");
    return 0;
  } else {
    console.log("Status: Differences detected between files.");
    return 1;
  }
}

function executeGbnf(args: string[]): number {
  let file: string | undefined;
  let out: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-o" || args[i] === "--output") {
      out = args[++i];
    } else if (!file) {
      file = args[i];
    }
  }

  const raw = readInput(file);
  const data = parseData(raw);

  let cols = ["value"];
  if (Array.isArray(data) && data.length > 0 && typeof data[0] === "object" && data[0] !== null) {
    cols = Object.keys(data[0]);
  }

  const grammar = `# JDogo GBNF Grammar (Schema: ${cols.join(", ")})
root ::= header "\\n" rows
header ::= "@${cols.join(",")}"
rows ::= row ("\\n" row)*
row ::= ${cols.map(() => 'value').join(' " | " ')}
value ::= [^|\\n\\r]+
`;

  writeOutput(grammar, out);
  return 0;
}

function executeSchemaCard(args: string[]): number {
  let file: string | undefined;
  let out: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-o" || args[i] === "--output") {
      out = args[++i];
    } else if (!file) {
      file = args[i];
    }
  }

  const raw = readInput(file);
  const data = parseData(raw);
  const card = generateSchemaCard(data);
  writeOutput(card, out);
  return 0;
}

function executeEval(args: string[]): number {
  let expr: string | undefined;
  let file: string | undefined;
  let out: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-o" || args[i] === "--output") {
      out = args[++i];
    } else if (!expr) {
      expr = args[i];
    } else if (!file) {
      file = args[i];
    }
  }

  if (!expr) {
    console.error("Error: Expression is required for eval command.");
    return 1;
  }

  const raw = readInput(file);
  const data = parseData(raw);
  const res = runCompute(expr, data);
  if (res.ok) {
    writeOutput(String(res.value), out);
    return 0;
  } else {
    console.error(`Compute Error: ${res.error}`);
    return 1;
  }
}

function printHelp(): void {
  console.log(`usage: jdogo [-h] [-v] {compact,decode,stats,diff,gbnf,schemacard,eval} ...

JDogo CLI: Ultra-compact, LLM-optimized serialization and context management.

Commands:
  compact     Encode JSON to JDogo compact string
  decode      Decode JDogo string to JSON
  schemacard  Generate a compact JDogo Schema Card from tabular data
  eval        Execute an AST query expression locally over tabular data
  stats       Analyze token savings and cost reduction
  diff        Compare two JDogo or JSON files
  gbnf        Generate GBNF grammar for llama.cpp constrained generation

Options:
  -h, --help     Show this help message
  -v, --version  Show version number
`);
}
