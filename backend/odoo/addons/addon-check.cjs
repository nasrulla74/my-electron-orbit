const fs = require("node:fs");
const path = require("node:path");

function registerAddonCheck({
  db, handle, probe, ownedServer, safeStorage,
  secureStorageAvailable, assertSession
}) {
  const source = fs.readFileSync(
    path.join(__dirname, "./addon-check.py"), "utf8"
  );

  handle("checkAddonRevision", async (userId, input) => {
    const row = db.prepare(`
      SELECT * FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `).get(input.id, userId);

    if (!row || row.status !== "ready") {
      throw new Error("Open a ready instance that you own.");
    }

    if (
      typeof input.name !== "string" ||
      !/^[a-z][a-z0-9_-]{2,39}$/.test(input.name)
    ) {
      throw new Error("Invalid repository name.");
    }

    const server = ownedServer(userId, row.server_id);
    secureStorageAvailable();

    let credentials;
    try {
      credentials = JSON.parse(safeStorage.decryptString(
        Buffer.from(server.credentials, "base64")
      ));
    } catch {
      throw new Error("Server credentials could not be decrypted.");
    }

    const payload = Buffer.from(JSON.stringify({
      id: row.id,
      name: input.name
    })).toString("base64");

    const script =
      "import base64,json\n" +
      `PAYLOAD=json.loads(base64.b64decode("${payload}"))\n` +
      source;

    const response = await probe(
      server, credentials, server.fingerprint, script, 180000
    );

    assertSession(userId);

    if (!response.metrics.success) {
      throw new Error(
        response.metrics.error || "Revision check failed."
      );
    }

    return response.metrics.data;
  });
}

module.exports = { registerAddonCheck };