const { randomUUID } = require("node:crypto");
const {
  buildContainerOps
} = require("./odoo-container-ops.cjs");

function registerContainerHandlers({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS odoo_container_operations (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      instance_id TEXT NOT NULL
        REFERENCES odoo_container_instances(id)
        ON DELETE CASCADE,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
  `);

  const running = new Set();

  function ownedInstance(userId, id) {
    const row = db.prepare(`
      SELECT *
      FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!row) {
      throw new Error("Instance not found.");
    }

    const metadata = JSON.parse(row.metadata_json);

    if (
  !["deleted", "deleting", "deletion-unknown"]
    .includes(row.status) &&
  !Number.isInteger(metadata.httpPort)
) {
      throw new Error(
        "This installation has no recorded HTTP port. " +
        "Open a successfully installed instance."
      );
    }

    return { row, metadata };
  }

  function history(userId, id) {
    return db.prepare(`
      SELECT action, status, message,
             created_at AS createdAt
      FROM odoo_container_operations
      WHERE instance_id = ? AND user_id = ?
      ORDER BY created_at DESC
      LIMIT 20
    `).all(id, userId);
  }

  async function query(userId, instance, action = "") {
    const { row, metadata } = instance;
    const server = ownedServer(userId, row.server_id);

    if (
  ["deleted", "deleting", "deletion-unknown"]
    .includes(row.status)
) {
  if (action) {
    throw new Error(
      "This instance is removed or awaiting deletion review."
    );
  }

  return {
    instance: {
      id: row.id,
      name: row.name,
      version: row.version,
      status: row.status,
      serverName: server.name,
      serverHost: server.host
    },
    live: {
      application: {
        running: false,
        status: row.status
      },
      database: {
        status: row.status
      },
      health: {
        ok: false
      }
    }
  };
}

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(
          Buffer.from(server.credentials, "base64")
        )
      );
    } catch {
      throw new Error(
        "Server credentials could not be decrypted."
      );
    }

    const response = await probe(
      server,
      credentials,
      server.fingerprint,
      buildContainerOps({
        id: row.id,
        httpPort: metadata.httpPort,
        action
      }),
      action ? 360000 : 120000
    );

    const result = response.metrics;

    if (!result.success) {
      throw new Error(
        result.error || "Container request failed."
      );
    }

    return {
      instance: {
        id: row.id,
        name: row.name,
        version: row.version,
        httpPort: metadata.httpPort,
        adminLogin: metadata.adminLogin || "",
        imageDigest: row.image_digest,
        serverName: server.name,
        serverHost: server.host
      },
      live: result.live
    };
  }

  handle("containerDetails", async (userId, input) => {
    const instance = ownedInstance(userId, input.id);
    const result = await query(userId, instance);

    assertSession(userId);

    return {
      ...result,
      history: history(userId, instance.row.id)
    };
  });

  handle("containerAction", async (userId, input) => {
    if (!["start", "stop", "restart"].includes(input.action)) {
      throw new Error("Unsupported container action.");
    }

    const instance = ownedInstance(userId, input.id);
    const server = ownedServer(
      userId,
      instance.row.server_id
    );

    const key =
      `${server.host}:${server.port}:${instance.row.id}`;

    if (running.has(key)) {
      throw new Error("An action is already running.");
    }

    running.add(key);

    const operationId = randomUUID();

    try {
      db.prepare(`
        INSERT INTO odoo_container_operations (
          id, user_id, instance_id,
          action, status, created_at
        )
        VALUES (?, ?, ?, ?, 'running', ?)
      `).run(
        operationId,
        userId,
        instance.row.id,
        input.action,
        new Date().toISOString()
      );

      const result = await query(
        userId,
        instance,
        input.action
      );

      const error = result.live.operationError;

      db.prepare(`
        UPDATE odoo_container_operations
        SET status = ?, message = ?, completed_at = ?
        WHERE id = ?
      `).run(
        error ? "failed" : "completed",
        error || "Command completed; see live status and health.",
        new Date().toISOString(),
        operationId
      );

      assertSession(userId);

      return {
        ...result,
        history: history(userId, instance.row.id)
      };
    } catch (error) {
      db.prepare(`
        UPDATE odoo_container_operations
        SET status = 'unconfirmed',
            message = ?,
            completed_at = ?
        WHERE id = ? AND status = 'running'
      `).run(
        String(error.message).slice(0, 4000),
        new Date().toISOString(),
        operationId
      );

      throw error;
    } finally {
      running.delete(key);
    }
  });
}

module.exports = { registerContainerHandlers };