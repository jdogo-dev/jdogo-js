// onReceipt: a listener sees every optimize() receipt and can never break optimize().
const assert = require("assert");
const { optimize, onReceipt, parse } = require("../dist/index.js");

const rows = Array.from({ length: 40 }, (_, i) => ({ id: i, name: "user " + i, active: i % 2 === 0 }));

// gets each receipt
let seen = [];
let stop = onReceipt((r) => seen.push(r));
const res = optimize(rows);
optimize([{ a: 1 }]);
stop();
assert.strictEqual(seen.length, 2);
assert.deepStrictEqual(seen[0], res.receipt);
assert.strictEqual(seen[1].chosen, "json");

// gets a copy
stop = onReceipt((r) => r.candidates.length = 0);
const res2 = optimize(rows);
stop();
assert.ok(res2.receipt.candidates.length > 0);

// remove stops calls, twice is harmless
seen = [];
stop = onReceipt((r) => seen.push(r));
stop(); stop();
optimize(rows);
assert.strictEqual(seen.length, 0);

// a failing listener does not break optimize()
const warn = console.warn; let warned = "";
console.warn = (...a) => { warned += a.join(" "); };
stop = onReceipt(() => { throw new Error("metrics backend down"); });
const res3 = optimize(rows);
stop();
console.warn = warn;
assert.deepStrictEqual(parse(res3.text), rows);
assert.ok(warned.includes("metrics backend down"));

assert.throws(() => onReceipt("nope"), TypeError);
console.log("✓ onReceipt: every receipt, copies, removal, failing listeners");
