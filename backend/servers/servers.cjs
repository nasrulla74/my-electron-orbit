const { Client } = require('ssh2');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { discoveryScript } = require('./odoo-discovery.cjs');
const { buildOdooScript } = require('../odoo/instances/odoo-operations.cjs');
const { buildSetupScript } = require('../odoo/instances/odoo-setup.cjs');
const { availableVersions, buildRuntimeScript } = require('../odoo/instances/odoo-runtime.cjs');
const { buildCreateScript } = require('../odoo/instances/odoo-create.cjs');
const { registerContainerHandlers } = require('../odoo/instances/container-handlers.cjs');
const { registerOdooTunnels } = require('./odoo-tunnels.cjs');
const { registerInstanceSettings } = require('../odoo/settings/instance-settings.cjs');
const { registerBackupHandlers } = require('../odoo/backups/backup-handlers.cjs');
const { registerBackupDownloads } = require('../odoo/backups/backup-downloads.cjs');
const { registerRestoreHandlers } = require('../odoo/restores/restore-handlers.cjs');
const { registerInstanceDeletion } = require('../odoo/instances/instance-delete.cjs');
const { registerDomainHandlers } = require('../odoo/domains/domain-handlers.cjs');
const { registerAddonCheck } = require('../odoo/addons/addon-check.cjs');
const { registerAddonDeployment } = require('../odoo/addons/addon-deploy.cjs');
const { registerLocalBackupUploads } = require('../odoo/restores/local-backup-handlers.cjs');
const { registerLocalBackupRestores } = require('../odoo/restores/local-restore-handlers.cjs');

// This script only reads system information.
const metricsScript = `
import json, os, platform, shutil, time

def cpu():
    with open('/proc/stat') as f:
        values = list(map(int, f.readline().split()[1:]))
    idle = values[3] + (values[4] if len(values) > 4 else 0)
    # guest time is already included in user/nice.
    return sum(values[:8]), idle

total1, idle1 = cpu()
time.sleep(0.3)
total2, idle2 = cpu()
delta = total2 - total1
cpu_percent = 100 * (1 - (idle2-idle1)/delta) if delta else 0

memory = {}
with open('/proc/meminfo') as f:
    for line in f:
        key, value = line.split(':', 1)
        memory[key] = int(value.strip().split()[0]) * 1024

memory_total = memory['MemTotal']
memory_available = memory.get('MemAvailable', memory.get('MemFree', 0))
disk = shutil.disk_usage('/')

with open('/proc/uptime') as f:
    uptime = float(f.read().split()[0])

os_name = platform.system()
try:
    with open('/etc/os-release') as f:
        for line in f:
            if line.startswith('PRETTY_NAME='):
                os_name = line.split('=', 1)[1].strip().strip('"')
except OSError:
    pass

print(json.dumps({
    'os': os_name,
    'hostname': platform.node(),
    'cores': os.cpu_count(),
    'cpuPercent': round(max(0, min(100, cpu_percent)), 1),
    'memoryTotal': memory_total,
    'memoryUsed': memory_total - memory_available,
    'diskTotal': disk.total,
    'diskUsed': disk.used,
    'uptimeSeconds': int(uptime),
    'pythonVersion': platform.python_version()
}))
`;

function registerServers({
  app,
  ipcMain,
  dialog,
  safeStorage,
  shell,
  auth,
  isTrustedRequest,
  getWindow,
}) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      username TEXT NOT NULL,
      auth_type TEXT NOT NULL,
      credentials TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS servers_owner
    ON servers(user_id);
  `);

  db.exec(`
  CREATE TABLE IF NOT EXISTS odoo_instances (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    server_id TEXT NOT NULL REFERENCES servers(id)
      ON DELETE CASCADE,
    service_name TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '',
    discovered_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(server_id, service_name)
  );
`);

  db.exec(`
  CREATE TABLE IF NOT EXISTS odoo_operations (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    instance_id TEXT NOT NULL REFERENCES odoo_instances(id)
      ON DELETE CASCADE,
    action TEXT NOT NULL,
    status TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    completed_at TEXT
  );
`);

  db.exec(`
  CREATE TABLE IF NOT EXISTS odoo_runtime_images (
    server_id TEXT NOT NULL REFERENCES servers(id)
      ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    version TEXT NOT NULL,
    tag TEXT NOT NULL,
    digest TEXT NOT NULL,
    architecture TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    verified_at TEXT NOT NULL,
    PRIMARY KEY(server_id, version)
  );

  CREATE TABLE IF NOT EXISTS odoo_runtime_operations (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL REFERENCES servers(id)
      ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    completed_at TEXT
  );
`);

  db.exec(`
  CREATE TABLE IF NOT EXISTS odoo_container_instances (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    server_id TEXT NOT NULL REFERENCES servers(id)
      ON DELETE CASCADE,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    image_digest TEXT NOT NULL,
    status TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(server_id, name)
  );
`);

  const connections = new Set();
  const selectedKeys = new Map();
  let saving = false;

  function currentUser() {
    const user = auth.current();
    if (!user) throw new Error('Sign in to manage servers.');
    return user.id;
  }

  function assertSession(userId) {
    if (auth.current()?.id !== userId) {
      throw new Error('Your session changed. Please try again.');
    }
  }

  function ownedServer(userId, id) {
    const server = db
      .prepare(
        `
      SELECT * FROM servers WHERE id = ? AND user_id = ?
    `,
      )
      .get(id, userId);

    if (!server) throw new Error('Server not found.');
    return server;
  }

  function publicServer(row) {
    return {
      id: row.id,
      name: row.name,
      host: row.host,
      port: row.port,
      username: row.username,
      authType: row.auth_type,
      fingerprint: row.fingerprint,
    };
  }

  function secureStorageAvailable() {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure storage is unavailable. Credentials were not saved.');
    }
  }

  function validate(input) {
    const name = String(input.name || '').trim();
    const host = String(input.host || '').trim();
    const username = String(input.username || '').trim();
    const port = Number(input.port || 22);

    if (!name || name.length > 100) {
      throw new Error('Enter a server name under 100 characters.');
    }

    // Allows DNS names, IPv4, and IPv6; not URLs or shell arguments.
    if (!host || host.length > 253 || !/^[a-zA-Z0-9.:-]+$/.test(host)) {
      throw new Error('Enter an IP address or hostname, without http://.');
    }

    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(username)) {
      throw new Error('Enter a valid SSH username.');
    }

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SSH port must be between 1 and 65535.');
    }

    if (!['password', 'key'].includes(input.authType)) {
      throw new Error('Choose password or SSH key authentication.');
    }

    return { name, host, username, port, authType: input.authType };
  }

  function credentialsFromInput(userId, input) {
    if (input.authType === 'password') {
      if (typeof input.password !== 'string' || !input.password || input.password.length > 4096) {
        throw new Error('Enter the SSH password.');
      }

      return { password: input.password };
    }

    const selected = selectedKeys.get(input.keyToken);

    if (!selected || selected.userId !== userId || selected.expires < Date.now()) {
      throw new Error('Select your private key again.');
    }

    return {
      privateKey: selected.content,
      passphrase: typeof input.passphrase === 'string' ? input.passphrase : '',
    };
  }

  function fingerprintLabel(hex) {
    return 'SHA256:' + Buffer.from(hex, 'hex').toString('base64').replace(/=+$/, '');
  }

  function probe(
    server,
    credentials,
    expectedFingerprint,
    script = metricsScript,
    requestTimeoutMs = 60000,
  ) {
    return new Promise((resolve, reject) => {
      const client = new Client();
      connections.add(client);

      let finished = false;
      let observedFingerprint = '';

      const timeout = setTimeout(() => {
        finish(
          new Error(
            'SSH operation timed out. Remote setup may still be running; ' +
              'check the server before retrying.',
          ),
        );
      }, requestTimeoutMs);

      function finish(error, metrics) {
        if (finished) return;
        finished = true;

        clearTimeout(timeout);
        connections.delete(client);
        client.destroy();

        if (error) reject(error);
        else
          resolve({
            metrics,
            fingerprint: observedFingerprint,
          });
      }

      client.on('error', (error) => {
        if (observedFingerprint && observedFingerprint !== expectedFingerprint) {
          const verificationError = new Error(
            expectedFingerprint
              ? 'The server SSH fingerprint has changed. Verify it before reconnecting.'
              : "Verify this server's SSH fingerprint.",
          );

          verificationError.fingerprint = observedFingerprint;
          verificationError.changed = Boolean(expectedFingerprint);
          finish(verificationError);
          return;
        }

        finish(error);
      });

      client.on('close', () => {
        if (!finished) {
          finish(new Error('SSH connection closed unexpectedly.'));
        }
      });

      client.on('ready', () => {
        client.exec('python3 -', (error, stream) => {
          if (error) return finish(error);

          let stdout = '';
          let stderr = '';
          let size = 0;

          stream.on('data', (chunk) => {
            size += chunk.length;

            if (size > 256 * 1024) {
              finish(new Error('Unexpectedly large monitoring response.'));
              return;
            }

            stdout += chunk.toString('utf8');
          });

          stream.stderr.on('data', (chunk) => {
            if (stderr.length < 8192) {
              stderr += chunk.toString('utf8');
            }
          });

          stream.on('error', finish);

          stream.on('close', (code) => {
            if (finished) return;

            if (code !== 0) {
              finish(
                new Error(
                  stderr.trim() || 'Monitoring failed. Confirm python3 is installed on the VPS.',
                ),
              );
              return;
            }

            try {
              const metrics = JSON.parse(stdout);

              if (script === metricsScript) {
                for (const key of [
                  'cpuPercent',
                  'memoryTotal',
                  'memoryUsed',
                  'diskTotal',
                  'diskUsed',
                  'uptimeSeconds',
                ]) {
                  if (!Number.isFinite(metrics[key])) {
                    throw new Error('Invalid metrics.');
                  }
                }
              } else if (script === discoveryScript) {
                if (!Array.isArray(metrics.instances)) {
                  throw new Error('Invalid discovery response.');
                }
              } else {
                if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) {
                  throw new Error('Invalid server response.');
                }
              }

              finish(null, metrics);
            } catch {
              finish(new Error('The server returned invalid monitoring data.'));
            }
          });

          stream.end(script);
        });
      });

      try {
        client.connect({
          host: server.host,
          port: server.port,
          username: server.username,
          ...credentials,
          hostHash: 'sha256',
          hostVerifier: (hash) => {
            observedFingerprint = fingerprintLabel(hash);
            return observedFingerprint === expectedFingerprint;
          },
          readyTimeout: 15000,
          keepaliveInterval: 5000,
        });
      } catch (error) {
        finish(error);
      }
    });
  }

  function handle(name, callback) {
    ipcMain.handle(`servers:${name}`, async (event, input) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        const userId = currentUser();

        return {
          data: await callback(userId, input || {}),
        };
      } catch (error) {
        return {
          error: error.message || 'Server operation failed.',
          fingerprint: error.fingerprint,
          changed: error.changed,
        };
      }
    });
  }

  handle('list', (userId) => {
    return db
      .prepare(
        `
      SELECT * FROM servers
      WHERE user_id = ?
      ORDER BY name COLLATE NOCASE
    `,
      )
      .all(userId)
      .map(publicServer);
  });

  handle('chooseKey', async (userId) => {
    const selection = await dialog.showOpenDialog(getWindow(), {
      title: 'Select your SSH private key',
      properties: ['openFile'],
    });

    if (selection.canceled) return null;

    const filePath = selection.filePaths[0];
    const stat = await fs.stat(filePath);

    if (!stat.isFile() || stat.size > 128 * 1024) {
      throw new Error('Select a private key under 128 KB.');
    }

    const content = await fs.readFile(filePath, 'utf8');

    if (!content.includes('PRIVATE KEY')) {
      throw new Error('Select the private key, not the .pub file.');
    }

    assertSession(userId);

    for (const [token, entry] of selectedKeys) {
      if (entry.expires < Date.now()) selectedKeys.delete(token);
    }

    const token = randomUUID();

    selectedKeys.set(token, {
      userId,
      content,
      expires: Date.now() + 15 * 60 * 1000,
    });

    return { token, name: path.basename(filePath) };
  });

  handle('test', async (userId, input) => {
    const server = validate(input);
    const credentials = credentialsFromInput(userId, input);

    const result = await probe(server, credentials, input.fingerprint || '');

    assertSession(userId);
    return result;
  });

  handle('save', async (userId, input) => {
    if (saving) throw new Error('A server is already being saved.');
    saving = true;

    try {
      secureStorageAvailable();

      const server = validate(input);
      const credentials = credentialsFromInput(userId, input);

      // Verify connection and host identity again before saving.
      const result = await probe(server, credentials, input.fingerprint || '');

      assertSession(userId);

      const encrypted = safeStorage.encryptString(JSON.stringify(credentials)).toString('base64');

      const id = randomUUID();

      db.prepare(
        `
        INSERT INTO servers (
          id, user_id, name, host, port, username,
          auth_type, credentials, fingerprint, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        id,
        userId,
        server.name,
        server.host,
        server.port,
        server.username,
        server.authType,
        encrypted,
        result.fingerprint,
        new Date().toISOString(),
      );

      if (input.keyToken) selectedKeys.delete(input.keyToken);

      return publicServer(ownedServer(userId, id));
    } finally {
      saving = false;
    }
  });

  handle('metrics', async (userId, input) => {
    const server = ownedServer(userId, input.id);
    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Credentials could not be decrypted. Re-add this server.');
    }

    const result = await probe(server, credentials, server.fingerprint);

    assertSession(userId);
    return result;
  });

  handle('remove', (userId, input) => {
    ownedServer(userId, input.id);

    db.prepare(
      `
      DELETE FROM servers WHERE id = ? AND user_id = ?
    `,
    ).run(input.id, userId);

    return null;
  });

  handle('discoverOdoo', async (userId, input) => {
    const server = ownedServer(userId, input.id);

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const result = await probe(server, credentials, server.fingerprint, discoveryScript);

    assertSession(userId);

    return result.metrics;
  });

  handle('listOdoo', (userId, input) => {
    ownedServer(userId, input.id);

    return db
      .prepare(
        `
    SELECT *
    FROM odoo_instances
    WHERE server_id = ? AND user_id = ?
    ORDER BY service_name
  `,
      )
      .all(input.id, userId)
      .map((row) => ({
        id: row.id,
        serverId: row.server_id,
        service: row.service_name,
        domain: row.domain,
        details: JSON.parse(row.discovered_json),
        updatedAt: row.updated_at,
      }));
  });

  handle('registerOdoo', async (userId, input) => {
    const server = ownedServer(userId, input.serverId);

    if (typeof input.service !== 'string' || !/^[A-Za-z0-9_.@:-]+\.service$/.test(input.service)) {
      throw new Error('Invalid service name.');
    }

    const domain = String(input.domain || '').trim();

    if (domain.length > 253 || (domain && !/^[a-zA-Z0-9.-]+$/.test(domain))) {
      throw new Error('Enter a domain without https://, a port, or a path.');
    }

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    // Re-check the remote service rather than trusting UI metadata.
    const result = await probe(server, credentials, server.fingerprint, discoveryScript);

    assertSession(userId);
    ownedServer(userId, input.serverId);

    const discovered = result.metrics.instances.find((item) => item.service === input.service);

    if (!discovered) {
      throw new Error('This service was not found. Run discovery again.');
    }

    const existing = db
      .prepare(
        `
    SELECT id
    FROM odoo_instances
    WHERE server_id = ? AND service_name = ?
  `,
      )
      .get(server.id, discovered.service);

    const id = existing?.id || randomUUID();

    db.prepare(
      `
    INSERT INTO odoo_instances (
      id, user_id, server_id, service_name,
      domain, discovered_json, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(server_id, service_name)
    DO UPDATE SET
      domain = excluded.domain,
      discovered_json = excluded.discovered_json,
      updated_at = excluded.updated_at
  `,
    ).run(
      id,
      userId,
      server.id,
      discovered.service,
      domain,
      JSON.stringify(discovered),
      new Date().toISOString(),
    );

    return { id };
  });

  const runningOdooOperations = new Set();

  function ownedOdooInstance(userId, id) {
    if (typeof id !== 'string') {
      throw new Error('Invalid instance.');
    }

    const instance = db
      .prepare(
        `
    SELECT *
    FROM odoo_instances
    WHERE id = ? AND user_id = ?
  `,
      )
      .get(id, userId);

    if (!instance) {
      throw new Error('Odoo instance not found.');
    }

    return instance;
  }

  async function queryOdoo(userId, instance, action = '') {
    const server = ownedServer(userId, instance.server_id);

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const result = await probe(
      server,
      credentials,
      server.fingerprint,
      buildOdooScript(instance.service_name, action),
    );

    return result.metrics;
  }

  function odooHistory(userId, instanceId) {
    return db
      .prepare(
        `
    SELECT id, action, status, message,
           created_at, completed_at
    FROM odoo_operations
    WHERE user_id = ? AND instance_id = ?
    ORDER BY created_at DESC
    LIMIT 20
  `,
      )
      .all(userId, instanceId);
  }

  function instanceSummary(userId, instance) {
    const server = ownedServer(userId, instance.server_id);

    return {
      id: instance.id,
      service: instance.service_name,
      domain: instance.domain,
      details: JSON.parse(instance.discovered_json),
      server: {
        id: server.id,
        name: server.name,
        host: server.host,
        username: server.username,
      },
    };
  }

  handle('odooDetails', async (userId, input) => {
    const instance = ownedOdooInstance(userId, input.id);
    const live = await queryOdoo(userId, instance);

    assertSession(userId);

    return {
      instance: instanceSummary(userId, instance),
      live,
      history: odooHistory(userId, instance.id),
    };
  });

  handle('odooAction', async (userId, input) => {
    if (!['start', 'stop', 'restart'].includes(input.action)) {
      throw new Error('Unsupported service action.');
    }

    const instance = ownedOdooInstance(userId, input.id);

    // Lock by the remote target, including duplicate Orbit registrations.
    const server = ownedServer(userId, instance.server_id);

    const operationKey = [server.host.toLowerCase(), server.port, instance.service_name].join(':');

    if (runningOdooOperations.has(operationKey)) {
      throw new Error('An operation is already running for this service.');
    }

    runningOdooOperations.add(operationKey);

    const operationId = randomUUID();

    try {
      db.prepare(
        `
      INSERT INTO odoo_operations (
        id, user_id, instance_id,
        action, status, created_at
      )
      VALUES (?, ?, ?, ?, 'running', ?)
    `,
      ).run(operationId, userId, instance.id, input.action, new Date().toISOString());

      const live = await queryOdoo(userId, instance, input.action);

      const operationError = live.operationError || '';

      db.prepare(
        `
      UPDATE odoo_operations
      SET status = ?, message = ?, completed_at = ?
      WHERE id = ?
    `,
      ).run(
        operationError ? 'failed' : 'completed',
        operationError
          ? operationError.slice(0, 4000)
          : 'Command completed. Check the current service state.',
        new Date().toISOString(),
        operationId,
      );

      assertSession(userId);

      return {
        instance: instanceSummary(userId, instance),
        live,
        history: odooHistory(userId, instance.id),
      };
    } catch (error) {
      db.prepare(
        `
      UPDATE odoo_operations
      SET status = 'failed',
          message = ?,
          completed_at = ?
      WHERE id = ?
    `,
      ).run(
        String(error.message || 'Operation failed.').slice(0, 4000),
        new Date().toISOString(),
        operationId,
      );

      throw error;
    } finally {
      runningOdooOperations.delete(operationKey);
    }
  });

  const preparingServers = new Set();

  async function runSetup(userId, serverId, mode) {
    const server = ownedServer(userId, serverId);

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const result = await probe(
      server,
      credentials,
      server.fingerprint,
      buildSetupScript(mode),
      mode === 'prepare' ? 35 * 60 * 1000 : 60000,
    );

    assertSession(userId);

    return result.metrics;
  }

  handle('odooPreflight', async (userId, input) => {
    return runSetup(userId, input.id, 'check');
  });

  handle('prepareOdoo16', async (userId, input) => {
    const server = ownedServer(userId, input.id);

    const target = `${server.host.toLowerCase()}:${server.port}`;

    if (preparingServers.has(target)) {
      throw new Error('Preparation is already running for this server.');
    }

    preparingServers.add(target);

    try {
      return await runSetup(userId, server.id, 'prepare');
    } finally {
      preparingServers.delete(target);
    }
  });

  const runtimeOperations = new Set();

  async function executeRuntime(userId, serverId, mode, version = '') {
    const server = ownedServer(userId, serverId);

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const result = await probe(
      server,
      credentials,
      server.fingerprint,
      buildRuntimeScript(mode, version),
      mode === 'check' ? 60000 : 35 * 60 * 1000,
    );

    assertSession(userId);

    return result.metrics;
  }

  handle('runtimeCatalogue', (userId, input) => {
    ownedServer(userId, input.id);

    return {
      versions: availableVersions,
      images: db
        .prepare(
          `
      SELECT version, tag, digest, architecture,
             size_bytes AS sizeBytes,
             verified_at AS verifiedAt
      FROM odoo_runtime_images
      WHERE server_id = ? AND user_id = ?
      ORDER BY version
    `,
        )
        .all(input.id, userId),
      operations: db
        .prepare(
          `
      SELECT action, version, status, message,
             created_at AS createdAt
      FROM odoo_runtime_operations
      WHERE server_id = ? AND user_id = ?
      ORDER BY created_at DESC
      LIMIT 10
    `,
        )
        .all(input.id, userId),
    };
  });

  handle('runtimeCheck', (userId, input) => {
    return executeRuntime(userId, input.id, 'check');
  });

  handle('runtimeAction', async (userId, input) => {
    if (!['install', 'image'].includes(input.action)) {
      throw new Error('Unsupported runtime action.');
    }

    const version = input.action === 'image' ? input.version : '';

    if (input.action === 'image' && !availableVersions.includes(version)) {
      throw new Error('Choose an available version.');
    }

    const server = ownedServer(userId, input.id);
    const target = `${server.host.toLowerCase()}:${server.port}`;

    if (runtimeOperations.has(target)) {
      throw new Error('Another runtime operation is already running.');
    }

    runtimeOperations.add(target);

    const operationId = randomUUID();

    try {
      db.prepare(
        `
      INSERT INTO odoo_runtime_operations (
        id, server_id, user_id, action,
        version, status, created_at
      )
      VALUES (?, ?, ?, ?, ?, 'running', ?)
    `,
      ).run(operationId, server.id, userId, input.action, version, new Date().toISOString());

      const result = await executeRuntime(userId, server.id, input.action, version);

      if (result.success && result.image) {
        const image = result.image;

        db.prepare(
          `
        INSERT INTO odoo_runtime_images (
          server_id, user_id, version, tag, digest,
          architecture, size_bytes, verified_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(server_id, version)
        DO UPDATE SET
          tag = excluded.tag,
          digest = excluded.digest,
          architecture = excluded.architecture,
          size_bytes = excluded.size_bytes,
          verified_at = excluded.verified_at
      `,
        ).run(
          server.id,
          userId,
          image.version,
          image.tag,
          image.digest,
          image.architecture,
          image.sizeBytes,
          new Date().toISOString(),
        );
      }

      db.prepare(
        `
      UPDATE odoo_runtime_operations
      SET status = ?, message = ?, completed_at = ?
      WHERE id = ?
    `,
      ).run(
        result.success ? 'completed' : 'failed',
        result.error || 'Operation completed.',
        new Date().toISOString(),
        operationId,
      );

      return result;
    } catch (error) {
      db.prepare(
        `
      UPDATE odoo_runtime_operations
      SET status = 'unknown', message = ?, completed_at = ?
      WHERE id = ?
    `,
      ).run(String(error.message).slice(0, 4000), new Date().toISOString(), operationId);

      throw error;
    } finally {
      runtimeOperations.delete(target);
    }
  });

  const creatingInstances = new Set();

  handle('containerInstances', (userId, input) => {
    ownedServer(userId, input.id);

    return db
      .prepare(
        `
    SELECT *
    FROM odoo_container_instances
    WHERE server_id = ? AND user_id = ?
    ORDER BY created_at DESC
  `,
      )
      .all(input.id, userId)
      .map((row) => ({
        id: row.id,
        name: row.name,
        version: row.version,
        status: row.status,
        metadata: JSON.parse(row.metadata_json),
        message: row.message,
        createdAt: row.created_at,
      }));
  });

  handle('createContainerInstance', async (userId, input) => {
    const server = ownedServer(userId, input.serverId);
    const name = String(input.name || '').trim();

    if (!/^[a-z][a-z0-9-]{2,39}$/.test(name)) {
      throw new Error('Use 3–40 lowercase letters, numbers, or hyphens. ' + 'Start with a letter.');
    }

    if (!availableVersions.includes(input.version)) {
      throw new Error('Choose an available Odoo version.');
    }

    const adminLogin = String(input.adminLogin || '').trim();

    if (!adminLogin || adminLogin.length > 150 || /[\r\n]/.test(adminLogin)) {
      throw new Error('Enter an administrator login.');
    }

    for (const key of ['adminPassword', 'masterPassword']) {
      if (typeof input[key] !== 'string' || input[key].length < 12 || input[key].length > 200) {
        throw new Error('Administrator and master passwords must contain 12–200 characters.');
      }
    }

    // This password goes into an INI configuration value.
    if (!/^[A-Za-z0-9!@$^*_=+.-]{12,200}$/.test(input.masterPassword)) {
      throw new Error(
        'For the master password use letters, numbers, ' + 'or these symbols: ! @ $ ^ * _ = + . -',
      );
    }

    const image = db
      .prepare(
        `
    SELECT *
    FROM odoo_runtime_images
    WHERE server_id = ? AND user_id = ? AND version = ?
  `,
      )
      .get(server.id, userId, input.version);

    if (!image) {
      throw new Error('Download and verify this version before creating an instance.');
    }

    const existing = db
      .prepare(
        `
    SELECT id
    FROM odoo_container_instances
    WHERE server_id = ? AND name = ?
  `,
      )
      .get(server.id, name);

    if (existing) {
      throw new Error('An instance with this name already exists.');
    }

    const target = `${server.host.toLowerCase()}:${server.port}`;

    if (creatingInstances.has(target)) {
      throw new Error('Another instance is being created on this server.');
    }

    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const id = randomUUID();
    const now = new Date().toISOString();

    creatingInstances.add(target);

    try {
      db.prepare(
        `
      INSERT INTO odoo_container_instances (
        id, user_id, server_id, name, version,
        image_digest, status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, 'installing', ?, ?)
    `,
      ).run(id, userId, server.id, name, input.version, image.digest, now, now);

      const result = await probe(
        server,
        credentials,
        server.fingerprint,
        buildCreateScript({
          id,
          name,
          version: input.version,
          digest: image.digest,
          adminLogin,
          adminPassword: input.adminPassword,
          masterPassword: input.masterPassword,
        }),
        45 * 60 * 1000,
      );

      const outcome = result.metrics;

      db.prepare(
        `
      UPDATE odoo_container_instances
      SET status = ?,
          metadata_json = ?,
          message = ?,
          updated_at = ?
      WHERE id = ?
    `,
      ).run(
        outcome.success ? 'ready' : 'failed',
        JSON.stringify(outcome.metadata || {}),
        outcome.error || '',
        new Date().toISOString(),
        id,
      );

      assertSession(userId);

      return {
        ...outcome,
        id,
      };
    } catch (error) {
      db.prepare(
        `
      UPDATE odoo_container_instances
      SET status = 'unknown',
          message = ?,
          updated_at = ?
      WHERE id = ? AND status = 'installing'
    `,
      ).run(String(error.message).slice(0, 4000), new Date().toISOString(), id);

      throw error;
    } finally {
      creatingInstances.delete(target);
    }
  });

  registerContainerHandlers({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
  });

  registerInstanceSettings({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
  });

  registerAddonCheck({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
  });

  const addonBackupSource = registerBackupHandlers({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
  });

  registerAddonDeployment({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    backupSource: addonBackupSource,
  });

  registerRestoreHandlers({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
  });

  const odooTunnels = registerOdooTunnels({
    db,
    handle,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    shell,
  });

  registerInstanceDeletion({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    closeTunnel: (userId, id) => odooTunnels.closeInstance(userId, id),
  });

  registerDomainHandlers({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    shell,
  });

  const backupDownloads = registerBackupDownloads({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    dialog,
    getWindow,
  });

  const localBackupUploads = registerLocalBackupUploads({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    dialog,
    getWindow,
  });

  registerLocalBackupRestores({
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
  });

  function disconnectAll() {
    odooTunnels.disconnectAll();
    backupDownloads.disconnectAll();
    localBackupUploads.disconnectAll();
    for (const client of connections) client.destroy();
    connections.clear();
    selectedKeys.clear();
  }

  return {
    disconnectAll,
    close() {
      disconnectAll();
      db.close();
    },
  };
}

module.exports = { registerServers };
