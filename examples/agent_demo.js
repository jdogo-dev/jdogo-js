#!/usr/bin/env node
/**
 * JDogo 2.0 TypeScript/JavaScript AI Agent Integration Demo
 * Demonstrates optimizing LLM tool responses and multi-turn context in Node.js.
 * Compatible with Vercel AI SDK, LangChain.js, and OpenAI tool calling.
 */

const jdogo = require("jdogo");
const { instructionFor } = require("jdogo/prompt");

function simulateFlightDatabase() {
  const origins = ["SFO", "JFK", "LHR", "HND", "CDG"];
  const destinations = ["DXB", "SIN", "FRA", "ORD", "LAX"];
  const airlines = ["SkyWings", "AeroGlobal", "JetStream", "PacificAir"];

  const flights = [];
  for (let i = 1; i <= 15; i++) {
    flights.push({
      flight_no: `FL-${1000 + i}`,
      airline: airlines[i % airlines.length],
      origin: origins[i % origins.length],
      destination: destinations[i % destinations.length],
      departure: `2026-11-0${1 + (i % 7)}T08:30:00Z`,
      price_usd: 350.0 + (i * 25.5),
      seats_available: 10 + (i % 20),
      refundable: i % 2 === 0
    });
  }
  return flights;
}

console.log("=".repeat(70));
console.log("🤖 JDogo 2.0 JavaScript / Node.js Agent Optimization Demo");
console.log("=".repeat(70));

// 1. Tool execution
console.log("\n[Step 1] Simulated Tool Call: search_flights()");
const flights = simulateFlightDatabase();
console.log(`Tool returned ${flights.length} flight records.`);

// 2. Compact encoding
const compactPayload = jdogo.encode(flights);
console.log("\n[Step 2] Compact JDogo Wire Representation:");
console.log(compactPayload.split("\n").slice(0, 4).join("\n") + "\n...[truncated for display]");

// 3. What optimize() would send, with its receipt
const { text, receipt } = jdogo.optimize(flights);
console.log("\n[Step 3] optimize() receipt:");
for (const c of receipt.candidates) console.log(`  • ${c.format.padEnd(12)}: ${c.tokens} tokens`);
console.log(`  • Chosen       : ${receipt.chosen} (${receipt.reason})`);
console.log(`  • Tokens saved : ${receipt.savedTokens} (${receipt.savedPercent}%), instruction included`);

// 4. Prompt
console.log("\n[Step 4] The prompt:");
const template = "User: 'Recommend the cheapest refundable flight.'\nFlight Data:\n{{data}}\nProvide your answer.";
let prompt = template.replace("{{data}}", text);
if (receipt.chosen !== "json") prompt = `${instructionFor(text)}\n\n${prompt}`;
console.log(prompt.substring(0, 320) + "\n...[truncated]...");

// 5. Deserialization fidelity
console.log("\n[Step 5] Restoring Data via decode():");
const restored = jdogo.decode(compactPayload);
console.log(`  • Successfully restored ${restored.length} objects.`);
console.log(`  • Flight #1: ${restored[0].flight_no} (${restored[0].airline}) - $${restored[0].price_usd}`);

console.log("\n" + "=".repeat(70));
console.log(`✅ Done. optimize() saved ${receipt.savedPercent}% of the prompt tokens for these rows.`);
console.log("=".repeat(70));
