const fs = require("node:fs");
const path = require("node:path");

function registerDomainHandlers({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
  shell
}) {
  const source = fs.readFileSync(
    path.join(__dirname, "./odoo-domains.py"),
    "utf8"
  );

  const encodedSource = Buffer.from(
    source
  ).toString("base64");

  async function operate(userId, input, action) {
    const row = db.prepare(
      "SELECT * FROM odoo_container_instances " +
      "WHERE id=? AND user_id=?"
    ).get(input.id, userId);

    if (!row) {
      throw new Error("Instance not found.");
    }

    if (
      action !== "status" &&
      row.status !== "ready"
    ) {
      throw new Error(
        "Open a ready instance before configuring its domain."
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

    const payload = {
      id: row.id,
      action,
      serverHost: server.host,
      domain: input.domain,
      email: input.email,
      agree: input.agree === true,
      confirmation: input.confirmation
    };

    const encoded = Buffer.from(
      JSON.stringify(payload)
    ).toString("base64");

    const script =
      "import base64,json\n" +
      `PAYLOAD=json.loads(base64.b64decode("${encoded}"))\n` +
      `WORKER_SOURCE="${encodedSource}"\n` +
      source;

    const response = await probe(
      server,
      credentials,
      server.fingerprint,
      script,
      90000
    );

    assertSession(userId);

    if (!response.metrics.success) {
      throw new Error(
        response.metrics.error ||
        "Domain request failed."
      );
    }

    return response.metrics.data;
  }

  handle("domainStatus", (userId, input) =>
    operate(userId, input, "status")
  );

  handle("checkDomain", (userId, input) =>
    operate(userId, input, "check")
  );

  handle("setupDomain", (userId, input) =>
    operate(userId, input, "setup")
  );

  handle("testDomainRenewal", (userId, input) =>
    operate(userId, input, "renewTest")
  );

  handle("removeDomain", (userId, input) =>
    operate(userId, input, "remove")
  );

  handle("openDomain", async (userId, input) => {
    const info = await operate(
      userId,
      input,
      "status"
    );

    const domain = info.settings?.domain;

    if (
      !info.settings?.enabled ||
      typeof domain !== "string" ||
      domain.length > 253 ||
      !/^[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?$/.test(domain) ||
      !domain.includes(".")
    ) {
      throw new Error(
        "No configured domain is available."
      );
    }

    await shell.openExternal(
      "https://" + domain + "/web/login?db=odoo"
    );

    return { opened: true };
  });
}

module.exports = { registerDomainHandlers };