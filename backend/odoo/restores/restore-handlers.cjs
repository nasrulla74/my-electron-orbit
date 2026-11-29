const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { buildCreateScript } = require("../instances/odoo-create.cjs");

function registerRestoreHandlers({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession
}) {
  const verifier = fs.readFileSync(
    path.join(__dirname, "./restore-verify.py")
  );

  const source =
    `VERIFIER_SOURCE = "${verifier.toString("base64")}"\n` +
    fs.readFileSync(
      path.join(__dirname, "./restore-worker.py"),
      "utf8"
    );

  const encodedSource = Buffer.from(source).toString("base64");

  const ids =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

  db.exec(`
    CREATE TABLE IF NOT EXISTS odoo_restore_jobs (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      source_id TEXT NOT NULL
        REFERENCES odoo_container_instances(id)
        ON DELETE CASCADE,
      target_id TEXT NOT NULL
        REFERENCES odoo_container_instances(id)
        ON DELETE CASCADE,
      backup_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  function owned(userId, id) {
    const row = db.prepare(`
      SELECT *
      FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!row) {
      throw new Error("Instance not found.");
    }

    return row;
  }

  async function remote(userId, row, payload) {
    const server = ownedServer(userId, row.server_id);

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

    const encoded = Buffer.from(
      JSON.stringify(payload)
    ).toString("base64");

    const script =
      "import base64,json\n" +
      `PAYLOAD=json.loads(base64.b64decode("${encoded}").decode("utf-8"))\n` +
      `WORKER_SOURCE="${encodedSource}"\n` +
      source;

    const response = await probe(
      server,
      credentials,
      server.fingerprint,
      script,
      payload.action === "info" ? 600000 : 60000
    );

    assertSession(userId);

    if (!response.metrics.success) {
      throw new Error(
        response.metrics.error || "Restore request failed."
      );
    }

    return response.metrics.data;
  }

  handle("startBackupRestore", async (userId, input) => {
    const sourceRow = owned(userId, input.id);
    const archiveSource = input.archiveSource || "local";

if (!["local", "r2"].includes(archiveSource)) {
  throw new Error("Select a valid archive source.");
}

    if (
      typeof input.backupId !== "string" ||
      !ids.test(input.backupId)
    ) {
      throw new Error("Invalid backup ID.");
    }

    const name = String(input.name || "").trim();

    if (!/^[a-z][a-z0-9-]{2,39}$/.test(name)) {
      throw new Error(
        "Use a new name of 3–40 lowercase letters, numbers, or hyphens."
      );
    }

    const login = String(input.adminLogin || "").trim();

    if (
      !login ||
      login.length > 150 ||
      /[\r\n]/.test(login)
    ) {
      throw new Error("Enter a valid administrator login.");
    }

    if (
      typeof input.adminPassword !== "string" ||
      input.adminPassword.length < 12 ||
      input.adminPassword.length > 200
    ) {
      throw new Error(
        "Use an administrator password of 12–200 characters."
      );
    }

    if (
      typeof input.masterPassword !== "string" ||
      !/^[A-Za-z0-9!@$^*_=+.-]{12,200}$/.test(
        input.masterPassword
      )
    ) {
      throw new Error(
        "Master password: 12–200 letters, numbers, or ! @ $ ^ * _ = + . -"
      );
    }

    const existing = db.prepare(`
      SELECT id
      FROM odoo_container_instances
      WHERE server_id = ? AND name = ?
    `).get(sourceRow.server_id, name);

    if (existing) {
      throw new Error(
        "That target name already exists. Choose a new name."
      );
    }

    const information = await remote(userId, sourceRow, {
  action: "info",
  sourceId: sourceRow.id,
  backupId: input.backupId,
  archiveSource
});

    if (
      !['16.0', '17.0', '18.0', '19.0', '20.0'].includes(information.version) ||
      !/^(?:docker.io\/library\/)?odoo@sha256:[a-f0-9]{64}$/.test(
        information.digest
      ) ||
      !/^(?:docker.io\/library\/)?postgres@sha256:[a-f0-9]{64}$/.test(information.postgresDigest) ||
      !/^[a-f0-9]{64}$/.test(information.sha256)
    ) {
      throw new Error("Unsupported backup metadata.");
    }

    const targetId = randomUUID();
    const now = new Date().toISOString();

    db.exec("BEGIN");

    try {
      db.prepare(`
        INSERT INTO odoo_container_instances (
          id,
          user_id,
          server_id,
          name,
          version,
          image_digest,
          status,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, 'restoring', ?, ?)
      `).run(
        targetId,
        userId,
        sourceRow.server_id,
        name,
        information.version,
        information.digest,
        now,
        now
      );

      db.prepare(`
        INSERT INTO odoo_restore_jobs (
          id,
          user_id,
          source_id,
          target_id,
          backup_id,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        targetId,
        userId,
        sourceRow.id,
        targetId,
        input.backupId,
        now
      );

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");

      if (String(error.message).includes("UNIQUE")) {
        throw new Error(
          "That target name already exists. Choose a new name."
        );
      }

      throw error;
    }

    const provisionScript = buildCreateScript({
      id: targetId,
      name,
      version: information.version,
      digest: information.digest,
      postgresDigest: information.postgresDigest,
      adminLogin: login,
      adminPassword: input.adminPassword,
      masterPassword: input.masterPassword
    });

    try {
      return await remote(userId, sourceRow, {
  action: "start",
  sourceId: sourceRow.id,
  targetId,
  backupId: input.backupId,
  archiveSource,
  sha256: information.sha256,
  name,
  adminLogin: login,
  adminPassword: input.adminPassword,
  provisionScript: Buffer.from(
    provisionScript
  ).toString("base64")
});
    } catch (error) {
      db.prepare(`
        UPDATE odoo_container_instances
        SET status = 'restore-unknown', message = ?
        WHERE id = ?
      `).run(
        "Could not confirm job start. Refresh restores before retrying.",
        targetId
      );

      throw error;
    }
  });

  handle("instanceRestores", async (userId, input) => {
    const sourceRow = owned(userId, input.id);

    const jobs = db.prepare(`
      SELECT *
      FROM odoo_restore_jobs
      WHERE source_id = ? AND user_id = ?
      ORDER BY created_at DESC
      LIMIT 20
    `).all(sourceRow.id, userId);

    if (!jobs.length) {
      return [];
    }

    const targets = jobs.map(job => job.target_id);

    const rows = await remote(userId, sourceRow, {
      action: "list",
      sourceId: sourceRow.id,
      targets
    });

    const allowed = new Set(targets);

    for (const row of rows) {
      if (!allowed.has(row.targetId)) {
        continue;
      }

        const target = owned(userId, row.targetId);

if (
  ["deleted", "deleting", "deletion-unknown"]
    .includes(target.status)
) {
  continue;
}

      const state =
        row.state === "completed"
          ? "ready"
          : row.state === "failed"
            ? "restore-failed"
            : "restoring";

      const metadata =
        row.state === "completed" ? row.metadata : null;

      if (metadata && metadata.id !== row.targetId) {
        throw new Error(
          "Restored target identity mismatch."
        );
      }

      if (metadata) {
        db.prepare(`
          UPDATE odoo_container_instances
          SET
            status = ?,
            metadata_json = ?,
            message = ?,
            updated_at = ?
          WHERE id = ? AND user_id = ?
        `).run(
          state,
          JSON.stringify(metadata),
          row.error || "",
          new Date().toISOString(),
          row.targetId,
          userId
        );
      } else {
        db.prepare(`
          UPDATE odoo_container_instances
          SET status = ?, message = ?, updated_at = ?
          WHERE id = ? AND user_id = ?
        `).run(
          state,
          row.error || row.phase,
          new Date().toISOString(),
          row.targetId,
          userId
        );
      }
    }

    const known = rows.filter(row =>
      allowed.has(row.targetId)
    );

    const reported = new Set(
      known.map(row => row.targetId)
    );

    for (const job of jobs) {
      if (!reported.has(job.target_id)) {
        const target = owned(userId, job.target_id);

        known.push({
          targetId: job.target_id,
          name: target.name,
          state: "unknown",
          phase:
            "Remote job status is unavailable. Inspect the server before retrying.",
          error: ""
        });
      }
    }

    return known;
  });
}

module.exports = { registerRestoreHandlers };