const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function registerBackupHandlers({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession
}) {
  const base = fs.readFileSync(
    path.join(__dirname, "./odoo-backups.py"),
    "utf8"
  ).replace(/\r\n/g, "\n");

  const extension = fs.readFileSync(
    path.join(__dirname, "./online-controller.py"),
    "utf8"
  );

  const engine = fs.readFileSync(
    path.join(__dirname, "./online-snapshot.py"),
    "utf8"
  );

  const schedules = fs.readFileSync(
    path.join(__dirname, "./backup-schedules.py"),
    "utf8"
  );

  const offsiteParts = fs.readFileSync(
    path.join(__dirname, "./offsite-r2.py"),
    "utf8"
  )
    .replace(/\r\n/g, "\n")
    .split("\n# OFFSITE_DISPATCH\n");

  if (offsiteParts.length !== 2) {
    throw new Error(
      "R2 dispatch marker was not found uniquely."
    );
  }

  const recovery = fs.readFileSync(
  path.join(__dirname, "./r2-recovery.py"),
  "utf8"
);

  const marker = '\nif __name__ == "__main__":';
  const position = base.indexOf(marker);

  if (
    position < 0 ||
    position !== base.lastIndexOf(marker)
  ) {
    throw new Error(
      "The backup worker main block was not found uniquely."
    );
  }

  const source =
    `ONLINE_ENGINE_SOURCE = "${Buffer.from(engine).toString("base64")}"\n` +
    base.slice(0, position) +
    "\n" +
    extension +
    "\n" +
    offsiteParts[0] +
    "\n" +
    recovery +
    "\n" +
    schedules +
    "\n" +
    offsiteParts[1] +
    "\n" +
    base.slice(position);

  const encodedSource = Buffer.from(
    source
  ).toString("base64");

  async function operate(userId, input, action) {
    const row = db.prepare(`
      SELECT *
      FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `).get(input.id, userId);

    if (!row) {
      throw new Error("Instance not found.");
    }

    if (
  ["deleted", "deleting", "deletion-unknown"]
    .includes(row.status) &&
  ["start", "scheduleSave", "scheduleRun", "r2Save"]
    .includes(action)
) {
  throw new Error(
    "Backups and schedules cannot start for a removed instance."
  );
}

    const server = ownedServer(
      userId,
      row.server_id
    );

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

    const mode =
      action === "start"
        ? input.mode
        : "maintenance";

    if (!["maintenance", "online"].includes(mode)) {
      throw new Error(
        "Select a backup mode. If selected already, " +
        "update the preload bridge and restart Orbit."
      );
    }

    if (
      action === "start" &&
      mode === "online" &&
      row.version !== "16.0"
    ) {
      throw new Error(
        "Online snapshot mode currently supports Odoo 16 only."
      );
    }

    const payload = {
      id: row.id,
      action,
      mode
    };

    if (action === "start") {
      payload.backupId = randomUUID();
    }

    if (
      action === "scheduleSave" ||
      action === "r2Save"
    ) {
      payload.settings = input.settings;
    }

    if (
  action === "r2Upload" ||
  action === "r2Recover"
) {
  payload.backupId = input.backupId;
}

    const encoded = Buffer.from(
      JSON.stringify(payload)
    ).toString("base64");

    const script =
      "import base64, json\n" +
      `PAYLOAD = json.loads(base64.b64decode("${encoded}").decode("utf-8"))\n` +
      `WORKER_SOURCE = "${encodedSource}"\n` +
      source;

    const response = await probe(
      server,
      credentials,
      server.fingerprint,
      script,
      60000
    );

    assertSession(userId);

    if (!response.metrics.success) {
      throw new Error(
        response.metrics.error ||
        "Backup request failed."
      );
    }

    return response.metrics.data;
  }

  handle("r2Status", (userId, input) =>
    operate(userId, input, "r2Get")
  );

  handle("saveR2", (userId, input) =>
    operate(userId, input, "r2Save")
  );

  handle("uploadR2", (userId, input) =>
    operate(userId, input, "r2Upload")
  );
  handle("recoverR2", (userId, input) =>
  operate(userId, input, "r2Recover")
);

  handle("backupSchedule", (userId, input) =>
    operate(userId, input, "scheduleGet")
  );

  handle("saveBackupSchedule", (userId, input) =>
    operate(userId, input, "scheduleSave")
  );

  handle("runBackupSchedule", (userId, input) =>
    operate(userId, input, "scheduleRun")
  );

  handle("instanceBackups", (userId, input) =>
    operate(userId, input, "list")
  );

    handle("createInstanceBackup", (userId, input) =>
    operate(userId, input, "start")
  );

  return source;
}

module.exports = { registerBackupHandlers };