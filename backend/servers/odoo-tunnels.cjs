const net = require("node:net");
const http = require("node:http");
const { Client } = require("ssh2");

function registerOdooTunnels({
  db,
  handle,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
  shell
}) {
  const entries = new Map();
  const pending = new Map();


  function getInstance(userId, id) {

    const row = db.prepare(`
      SELECT *
      FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!row) {
      throw new Error("Instance not found.");
    }

    if (
  ["deleted", "deleting", "deletion-unknown"]
    .includes(row.status)
) {
  throw new Error(
    "This instance is removed or awaiting deletion review."
  );
}

    const metadata = JSON.parse(row.metadata_json);
    const port = metadata.httpPort;

    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      throw new Error(
        "This instance has no valid recorded HTTP port."
      );
    }

    return { row, port };
  }

  function close(entry) {
    if (!entry || entry.closed) return;

    entry.closed = true;
    entry.ready = false;

    for (const socket of entry.sockets) {
      socket.destroy();
    }

    for (const stream of entry.streams) {
      stream.destroy();
    }

    if (entry.server?.listening) {
      entry.server.close();
    }

    entry.client.destroy();

    if (entries.get(entry.key) === entry) {
      entries.delete(entry.key);
    }
  }

  function checkLogin(url) {
    return new Promise((resolve, reject) => {
      const request = http.get(
        url,
        { agent: false },
        response => {
          response.resume();

          if (
            response.statusCode >= 200 &&
            response.statusCode < 400
          ) {
            resolve();
          } else {
            reject(new Error(
              `Odoo returned HTTP ${response.statusCode}. ` +
              "Check its logs."
            ));
          }
        }
      );

      request.setTimeout(10000, () => {
        request.destroy(new Error(
          "Odoo did not respond through the SSH tunnel."
        ));
      });

      request.on("error", reject);
    });
  }

  async function start(userId, instance, key) {
    const server = ownedServer(
      userId,
      instance.row.server_id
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

    const client = new Client();

    const entry = {
      key,
      client,
      server: null,
      sockets: new Set(),
      streams: new Set(),
      ready: false,
      closed: false,
      url: ""
    };

    entries.set(key, entry);

    try {
      await new Promise((resolve, reject) => {
        let changedFingerprint = false;

        const timer = setTimeout(() => {
          finish(new Error("SSH connection timed out."));
        }, 20000);

        function finish(error) {
          clearTimeout(timer);

          client.removeListener("ready", onReady);
          client.removeListener("error", onError);
          client.removeListener("close", onClose);

          if (error) reject(error);
          else resolve();
        }

        function onReady() {
          finish();
        }

        function onError(error) {
          finish(
            changedFingerprint
              ? new Error(
                  "SSH fingerprint does not match the saved server. " +
                  "Verify the server identity before reconnecting."
                )
              : error
          );
        }

        function onClose() {
          finish(new Error("SSH connection closed."));
        }

        client.once("ready", onReady);
        client.once("error", onError);
        client.once("close", onClose);

        client.connect({
          host: server.host,
          port: server.port,
          username: server.username,
          ...credentials,
          readyTimeout: 15000,
          keepaliveInterval: 15000,
          keepaliveCountMax: 3,
          hostHash: "sha256",

          hostVerifier: hex => {
            const fingerprint =
              "SHA256:" +
              Buffer.from(hex, "hex")
                .toString("base64")
                .replace(/=+$/, "");

            changedFingerprint =
              fingerprint !== server.fingerprint;

            return !changedFingerprint;
          }
        });
      });

      client.on("error", () => close(entry));
      client.on("close", () => close(entry));

      assertSession(userId);

      if (entry.closed) {
        throw new Error("SSH connection closed.");
      }

      const listener = net.createServer(socket => {
        if (entry.closed) {
          socket.destroy();
          return;
        }

        entry.sockets.add(socket);
        socket.pause();

        socket.on("error", () => {});

        socket.on("close", () => {
          entry.sockets.delete(socket);
        });

        client.forwardOut(
          "127.0.0.1",
          socket.remotePort || 0,
          "127.0.0.1",
          instance.port,

          (error, stream) => {
            if (error) {
              socket.destroy();
              return;
            }

            if (entry.closed || socket.destroyed) {
              stream.destroy();
              return;
            }

            entry.streams.add(stream);

            stream.on("error", () => {
              socket.destroy();
            });

            stream.on("close", () => {
              entry.streams.delete(stream);
              socket.destroy();
            });

            socket.on("close", () => {
              stream.destroy();
            });

            socket.pipe(stream).pipe(socket);
            socket.resume();
          }
        );
      });

      entry.server = listener;

      await new Promise((resolve, reject) => {
        listener.once("error", reject);

        // Let Windows choose an available local port.
        listener.listen(0, "127.0.0.1", resolve);
      });

      listener.on("error", () => close(entry));

      if (entry.closed) {
        listener.close();
        throw new Error("Tunnel was closed.");
      }

      assertSession(userId);

      entry.url =
        `http://127.0.0.1:${listener.address().port}` +
        "/web/login?db=odoo";

      await checkLogin(entry.url);

      assertSession(userId);

      if (entry.closed) {
        throw new Error("Tunnel was closed.");
      }

      entry.ready = true;

      return entry;
    } catch (error) {
      close(entry);
      throw error;
    }
  }

  handle("openOdoo", async (userId, input) => {
    const instance = getInstance(userId, input.id);
    const key = `${userId}:${instance.row.id}`;

    let entry = entries.get(key);

    if (!entry?.ready || entry.closed) {
      let operation = pending.get(key);

      if (!operation) {
        operation = start(userId, instance, key);
        pending.set(key, operation);

        operation.finally(() => {
          if (pending.get(key) === operation) {
            pending.delete(key);
          }
        }).catch(() => {});
      }

      entry = await operation;
    }

    assertSession(userId);

    if (entry.closed) {
      throw new Error(
        "Tunnel was closed. Open it again."
      );
    }

    // The browser receives only this generated local URL.
    await shell.openExternal(entry.url);

    return {
      connected: true,
      url: entry.url
    };
  });

  handle("odooTunnelStatus", (userId, input) => {
    const instance = getInstance(userId, input.id);
    const entry = entries.get(
      `${userId}:${instance.row.id}`
    );

    return {
      connected: Boolean(
        entry?.ready && !entry.closed
      ),

      url:
        entry?.ready && !entry.closed
          ? entry.url
          : ""
    };
  });

  handle("closeOdoo", (userId, input) => {
    const instance = getInstance(userId, input.id);

    close(entries.get(
      `${userId}:${instance.row.id}`
    ));

    return {
      connected: false,
      url: ""
    };
  });

  return {
  closeInstance(userId, id) {
    close(entries.get(`${userId}:${id}`));
  },
    disconnectAll() {
      for (const entry of [...entries.values()]) {
        close(entry);
      }

      pending.clear();
    }
  };
}

module.exports = { registerOdooTunnels };