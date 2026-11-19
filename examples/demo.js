const { JDogo } = require("../dist/index");

// Agent Swarm Task Pipeline Data
const agentTrace = [
  { step: 1, agent: "planner", action: "decompose_goal", status: "completed", duration_ms: 145 },
  { step: 2, agent: "researcher", action: "vector_search", status: "completed", duration_ms: 320 },
  { step: 3, agent: "coder", action: "generate_diff", status: "in_progress", duration_ms: 890 }
];

const rawJson = JSON.stringify(agentTrace, null, 2);
const jdogoText = JDogo.encode(agentTrace);

console.log("=== Raw JSON Trace ===");
console.log(rawJson);
console.log(`Chars: ${rawJson.length}\n`);

console.log("=== JDogo 2.0 Streaming Wire ===");
console.log(jdogoText);
console.log(`Chars: ${jdogoText.length}`);
console.log(`Overhead Reduction: ${(100 - (jdogoText.length / rawJson.length) * 100).toFixed(1)}%\n`);

console.log("=== Zero-Copy Columnar Vectors ===");
console.log(JDogo.toColumnar(jdogoText));
