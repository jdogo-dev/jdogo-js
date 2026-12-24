// Decode speed for spec 2.2 time columns ('+t' / '+t3'), against the same rows written without them.
// Fixed data (no randomness), warm-up, then several timed runs; prints the median per run.
//   npm run build && node bench/time_columns.js [rows=10000] [runs=30]
"use strict";
const jdogo = require(process.env.JDOGO_DIST || "../dist/index.js");

const ROWS = Number(process.argv[2] || 10000);
const RUNS = Number(process.argv[3] || 30);
const WARMUP = 20;

function rows(millis) {
  const out = [];
  let t = Date.UTC(2026, 10, 1, 8, 5, 51, 0);
  for (let i = 0; i < ROWS; i++) {
    t += millis ? 250 + ((i * 7919) % 1500) : 1000 * (1 + ((i * 31) % 90));
    const iso = new Date(t).toISOString();
    out.push({ id: i + 1, at: millis ? iso : iso.replace(/\.\d{3}Z$/, "Z"), sensor: `s${i % 12}`, value: (i * 37) % 1000 });
  }
  return out;
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function bench(label, text, expected) {
  const got = jdogo.decode(text);
  if (JSON.stringify(got) !== JSON.stringify(expected)) throw new Error(`${label}: decoded values differ`);
  for (let i = 0; i < WARMUP; i++) jdogo.decode(text);
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = process.hrtime.bigint();
    jdogo.decode(text);
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  console.log(`${label.padEnd(28)} ${median(times).toFixed(2).padStart(7)} ms  (${text.length} chars)`);
}

console.log(`decode, ${ROWS} rows, median of ${RUNS} runs after ${WARMUP} warm-up, node ${process.version}`);
for (const millis of [false, true]) {
  const data = rows(millis);
  const tag = millis ? "+t3" : "+t";
  bench(`plain timestamps (${tag} data)`, jdogo.encode(data), data);
  bench(`time column ${tag}`, jdogo.encode(data, { timeDeltas: true }), data);
}
