const fs = require("node:fs");
const path = require("node:path");

function buildContainerOps(payload) {
  const encoded = Buffer.from(
    JSON.stringify(payload)
  ).toString("base64");

  const source = fs.readFileSync(
    path.join(__dirname, "./odoo-container-ops.py"),
    "utf8"
  );

  return (
    "import base64, json\n" +
    `PAYLOAD = json.loads(base64.b64decode("${encoded}").decode("utf-8"))\n` +
    source
  );
}

module.exports = { buildContainerOps };