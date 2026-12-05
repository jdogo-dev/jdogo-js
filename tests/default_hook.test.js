// encode(data, { default }) and jsonDefault: application values, as JSON.stringify writes them.
const assert = require("assert");
const jdogo = require("jdogo");

assert.throws(() => jdogo.encode({ d: new Date(0) }), jdogo.EncodeError);

class Money { constructor(c) { this.cents = c; } toJSON() { return (this.cents / 100).toFixed(2); } }
const value = { at: new Date(Date.UTC(2026, 0, 2)), price: new Money(1999), tags: new Set(["a", "b"]), m: new Map([["k", 1]]), bytes: new Uint8Array([1, 2]), rows: [{ when: new Date(0) }] };
const expected = { at: "2026-01-02T00:00:00.000Z", price: "19.99", tags: ["a", "b"], m: { k: 1 }, bytes: [1, 2], rows: [{ when: "1970-01-01T00:00:00.000Z" }] };
for (const mode of ["compact", "readable", "typed"]) {
  assert.deepStrictEqual(jdogo.decode(jdogo.encode(value, { mode, default: jdogo.jsonDefault })), expected, mode);
}
assert.throws(() => jdogo.encode({ f: () => 1 }, { default: jdogo.jsonDefault }), jdogo.EncodeError);
assert.throws(() => jdogo.encode({ s: Symbol("x") }, { default: (v) => v }), jdogo.EncodeError);
assert.deepStrictEqual(jdogo.decode(jdogo.encode({ s: new Set([3, 1]) }, { default: (v) => [...v].sort() })), { s: [1, 3] });
console.log("✓ encode default hook and jsonDefault");
