// ground() strips a trailing "respond with only ..." instruction. The pattern must stay linear on long input
// (a question of 50,000 spaces took seconds with the old pattern) and give the same results as before.
const assert = require("assert");
const { ground } = require("jdogo/compute");

assert.strictEqual(ground("How many orders shipped? Respond with only the number.", "id"),
  "How many orders shipped? First list the id of every matching row, separated by commas. Then write a final line exactly: Count: <number>");
assert.strictEqual(ground("How many orders shipped   reply with only a number  ", "id").split(" First")[0], "How many orders shipped?");

for (const q of ["answer with only" + " ".repeat(50000) + "x?y", " ".repeat(50000) + "x", "How many" + "\t".repeat(50000)]) {
  const t = Date.now();
  ground(q, "id");
  assert.ok(Date.now() - t < 500, `ground() took ${Date.now() - t} ms on a ${q.length}-character question`);
}
console.log("trailing_regex: ok");
