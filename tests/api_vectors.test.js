// The shared 3.0 API vectors (spec fixtures/api_vectors.json): the same encode and decode results in every SDK.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { encode, decode, DecodeError, LimitError, JDogoError } = require("jdogo");

// Read with jdogo's own reader: JSON.parse would round integers beyond 2^53 before the encoder sees them
const v = decode(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "api_vectors.json"), "utf8"));
const ERRORS = {
  decode: (e) => e instanceof DecodeError,
  limit: (e) => e instanceof LimitError,
  argument: (e) => e instanceof Error && !(e instanceof JDogoError),
};
const valueOf = (c) => {
  if (!("nest" in c)) return c.value;
  let x = 1;
  for (let i = 0; i < c.nest; i++) x = [x];
  return x;
};

for (const k of ["encode", "encodeErrors", "decode", "decodeErrors"]) assert.ok(v[k].length > 0, k);

for (const c of v.encode) {
  const got = encode(c.value, { mode: c.mode, timeDeltas: c.timeDeltas });
  assert.strictEqual(got, c.expected, c.name);
  assert.deepStrictEqual(decode(got), c.value, `${c.name}: decode`);
}
for (const c of v.encodeErrors) {
  assert.throws(() => encode(valueOf(c), { mode: c.mode, timeDeltas: c.timeDeltas }), ERRORS[c.error], c.name);
}
for (const c of v.decode) {
  assert.deepStrictEqual(decode(c.text), c.expected, c.name);
}
for (const c of v.decodeErrors) {
  assert.throws(() => decode(c.text), (e) => ERRORS[c.error](e) && e instanceof JDogoError, c.name);
}

const n = v.encode.length + v.encodeErrors.length + v.decode.length + v.decodeErrors.length;
console.log(`✓ API vectors: ${n} cases, the same results as every SDK`);
