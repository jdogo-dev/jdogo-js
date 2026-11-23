const assert = require("assert");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execSync } = require("child_process");

const {
  getSystemPromptHeader,
  wrapToolOutput,
  compressContext,
  isJDogoMediaType,
  formatJDogoBody,
  parseJDogoBody,
  jdogoResponse
} = require("../dist/index");

console.log("Running TypeScript AI & Middleware & CLI tests...");

// 1. AI tests
const header = getSystemPromptHeader();
assert(header.includes("FORMAT SPECIFICATION: JDOGO"), "Header must include specification");

const toolOut = wrapToolOutput([{ id: 1, name: "Alpha" }, { id: 2, name: "Beta" }]);
assert(toolOut.includes("@id,name"), "Tool output must include header");
assert(toolOut.includes("1|Alpha"), "Tool output must include row");

const toolOutAuto = wrapToolOutput([{ id: 1, name: "Alpha" }, { id: 2, name: "Beta" }], undefined, "auto");
assert(toolOutAuto.includes("@id,name"), "Auto output must include header");
assert(toolOutAuto.includes("1,Alpha"), "Auto output must include comma row");

const largeData = Array.from({ length: 100 }, (_, i) => ({ id: i, text: `Item long content description ${i}` }));
const truncated = wrapToolOutput(largeData, 20);
assert(truncated.includes("TRUNCATED"), "Should be truncated when exceeding token limit");

const truncatedAuto = wrapToolOutput(largeData, 20, "auto");
assert(truncatedAuto.includes("TRUNCATED"), "Auto should be truncated when exceeding token limit");
assert(truncatedAuto.includes("@id,text"), "Auto truncated must include header");

const ctx = compressContext([{ pageContent: "Sample doc snippet", metadata: { source: "web" } }]);
assert(ctx.includes("[CONTEXT DATA]:"), "Context block header must be present");
assert(ctx.includes("Sample doc snippet"), "Doc snippet must be encoded");

const ctxAuto = compressContext([{ pageContent: "Sample doc snippet", metadata: { source: "web" } }], "auto");
assert(ctxAuto.includes("Data (1 row):"), "Context block counted header must be present");
assert(ctxAuto.includes("@content,source"), "Auto context must include header");
assert(ctxAuto.includes("Sample doc snippet,web"), "Auto context must include row");

// 2. Middleware tests
assert(isJDogoMediaType("application/jdogo"));
assert(isJDogoMediaType("application/jdogo+compact; charset=utf-8"));
assert(isJDogoMediaType("application/jdogo+typed"));
assert(!isJDogoMediaType("application/json"));
assert(!isJDogoMediaType(null));

const testData = [{ server: "us-east-1", ping: 12 }, { server: "eu-central-1", ping: 18 }];
const formatted = formatJDogoBody(testData);
assert(formatted.includes("@server,ping"));
const parsed = parseJDogoBody(formatted, "application/jdogo");
assert.deepStrictEqual(parsed, testData);

// 3. CLI execution tests
const binPath = path.resolve(__dirname, "../bin/jdogo.js");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jdogo-ts-test-"));
const sampleJsonPath = path.join(tmpDir, "sample.json");
const sampleJdogoPath = path.join(tmpDir, "sample.jdogo");
const decodedJsonPath = path.join(tmpDir, "decoded.json");

fs.writeFileSync(sampleJsonPath, JSON.stringify(testData, null, 2), "utf-8");

// compact command
execSync(`node "${binPath}" compact "${sampleJsonPath}" -o "${sampleJdogoPath}"`);
const jdogoContent = fs.readFileSync(sampleJdogoPath, "utf-8");
assert(jdogoContent.includes("@server,ping"));
assert(jdogoContent.includes("us-east-1|12"));

// decode command
execSync(`node "${binPath}" decode "${sampleJdogoPath}" -o "${decodedJsonPath}"`);
const decodedObj = JSON.parse(fs.readFileSync(decodedJsonPath, "utf-8"));
assert.deepStrictEqual(decodedObj, testData);

// stats command
const statsOutput = execSync(`node "${binPath}" stats "${sampleJsonPath}"`).toString();
assert(statsOutput.includes("JDOGO EFFICIENCY & SAVINGS REPORT"));
assert(statsOutput.includes("PROJECTED ANNUAL LLM INFERENCE COST REDUCTION"));

// diff command
const sameDiff = execSync(`node "${binPath}" diff "${sampleJsonPath}" "${sampleJsonPath}"`).toString();
assert(sameDiff.includes("100% IDENTICAL"));

// gbnf command
const gbnfPath = path.join(tmpDir, "grammar.gbnf");
execSync(`node "${binPath}" gbnf "${sampleJsonPath}" -o "${gbnfPath}"`);
const gbnfContent = fs.readFileSync(gbnfPath, "utf-8");
assert(gbnfContent.includes("root ::="));
assert(gbnfContent.includes("@server,ping"));

// Cleanup
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log("All TypeScript AI, Middleware, and CLI tests passed successfully!");
