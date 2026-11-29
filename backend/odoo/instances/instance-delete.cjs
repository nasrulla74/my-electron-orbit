const fs = require("node:fs");
const path = require("node:path");

function registerInstanceDeletion({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
  closeTunnel
}) {
  const source = fs.readFileSync(
    path.join(__dirname, "./instance-delete.py"),
    "utf8"
  );

  const running = new Set();

  function owned(userId, id) {
    const row = db.prepare(
      "SELECT * FROM odoo_container_instances " +
      "WHERE id=? AND user_id=?"
    ).get(id, userId);

    if (!row) {
      throw new Error("Instance not found.");
    }

    if (
      ["installing", "restoring", "restore-unknown"]
        .includes(row.status)
    ) {
      throw new Error(
        "Installation or restore is pending. " +
        "Refresh its status before deleting."
      );
    }

    return row;
  }

  async function remote(userId, row, input, action) {
    if (typeof input.removeData !== "boolean") {
      throw new Error(
        "Choose whether to delete instance storage."
      );
    }

    if (
      action === "delete" &&
      (
        input.confirmation !== row.name ||
        !/^[a-f0-9]{64}$/.test(input.fingerprint || "")
      )
    ) {
      throw new Error(
        "Review the resources and type the exact instance name."
      );
    }

    const server = ownedServer(userId, row.server_id);

    secureStorageAvailable();

    const credentials = JSON.parse(
      safeStorage.decryptString(
        Buffer.from(server.credentials, "base64")
      )
    );

    const encoded = Buffer.from(JSON.stringify({
      id: row.id,
      name: row.name,
      action,
      removeData: input.removeData,
      confirmation: input.confirmation,
      fingerprint: input.fingerprint
    })).toString("base64");

    const script =
      "import base64,json\n" +
      `PAYLOAD=json.loads(base64.b64decode("${encoded}"))\n` +
      source;

    const response = await probe(
      server,
      credentials,
      server.fingerprint,
      script,
      240000
    );

    assertSession(userId);

    if (!response.metrics.success) {
      throw new Error(
        response.metrics.error ||
        "Deletion could not be confirmed."
      );
    }

    return response.metrics.data;
  }

  handle("instanceDeletePlan", (userId, input) =>
    remote(
      userId,
      owned(userId, input.id),
      input,
      "plan"
    )
  );

  handle("deleteContainerInstance", async (userId, input) => {
    const row = owned(userId, input.id);

    if (running.has(row.id)) {
      throw new Error("Deletion is already running.");
    }

    if (
      input.confirmation !== row.name ||
      typeof input.removeData !== "boolean" ||
      !/^[a-f0-9]{64}$/.test(input.fingerprint || "")
    ) {
      throw new Error(
        "Review deletion and type the exact instance name."
      );
    }

    running.add(row.id);

    try {
      db.prepare(
        "UPDATE odoo_container_instances " +
        "SET status='deleting',updated_at=? WHERE id=?"
      ).run(new Date().toISOString(), row.id);

      closeTunnel(userId, row.id);

      const receipt = await remote(
        userId,
        row,
        input,
        "delete"
      );

      if (
        receipt.state !== "completed" ||
        receipt.id !== row.id
      ) {
        throw new Error(
          "Deletion receipt could not be verified."
        );
      }

      const metadata = {
        ...JSON.parse(row.metadata_json),
        deletedAt: receipt.completedAt,
        dataRemoved: receipt.removeData
      };

      db.prepare(
        "UPDATE odoo_container_instances " +
        "SET status='deleted',metadata_json=?," +
        "message=?,updated_at=? WHERE id=?"
      ).run(
        JSON.stringify(metadata),
        "Instance removed. Backup history preserved.",
        new Date().toISOString(),
        row.id
      );

      return receipt;
    } catch (error) {
      db.prepare(
        "UPDATE odoo_container_instances " +
        "SET status='deletion-unknown',message=?," +
        "updated_at=? WHERE id=?"
      ).run(
        "Deletion not confirmed. " +
        "Review remaining resources before retrying.",
        new Date().toISOString(),
        row.id
      );

      throw error;
    } finally {
      running.delete(row.id);
    }
  });
}

module.exports = { registerInstanceDeletion };