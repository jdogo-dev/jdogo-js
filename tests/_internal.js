// Tests reach JDogo's internals through this one file. Applications use "jdogo" and its subpaths
// ("jdogo/stream", "jdogo/integrations", "jdogo/compute", "jdogo/prompt", "jdogo/experimental");
// api_surface.test.js checks exactly what those export.
const root = require("../dist/index");
const doc = require("../dist/doc");
module.exports = {
  ...require("../dist/legible"),
  ...require("../dist/compute"),
  ...require("../dist/ai"),
  ...require("../dist/adapters"),
  ...require("../dist/middleware"),
  ...require("../dist/optimizer"),
  ...require("../dist/vercel"),
  ...require("../dist/api/experimental"),
  ...root,
  doc,
  docEncode: doc.encode,
  docDecode: doc.decode,
  iterDocDecode: doc.iterDecode,
  DocStreamReader: doc.DocStreamReader,
  DocStreamWriter: doc.DocStreamWriter,
};
