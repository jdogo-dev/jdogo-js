const jdogo = require("jdogo");

// Agent Swarm Task Pipeline Data
const agentTrace = [
  { step: 1, agent: "planner", action: "decompose_goal", status: "completed", duration_ms: 145 },
  { step: 2, agent: "researcher", action: "vector_search", status: "completed", duration_ms: 320 },
  { step: 3, agent: "coder", action: "generate_diff", status: "in_progress", duration_ms: 890 }
];

const rawJson = JSON.stringify(agentTrace, null, 2);
const jdogoText = jdogo.encode(agentTrace);

console.log("=== Raw JSON Trace ===");
console.log(rawJson);
console.log(`Chars: ${rawJson.length}\n`);

console.log("=== JDogo ===");
console.log(jdogoText);
console.log(`Chars: ${jdogoText.length}`);
console.log(`Overhead Reduction: ${(100 - (jdogoText.length / rawJson.length) * 100).toFixed(1)}%\n`);

console.log("=== Read It Back ===");
console.log(JSON.stringify(jdogo.decode(jdogoText)) === JSON.stringify(agentTrace));

console.log("\n=== What optimize() Would Send ===");
const { receipt } = jdogo.optimize(agentTrace);
console.log(`${receipt.chosen} - ${receipt.reason} - ${receipt.savedTokens} tokens saved`);
