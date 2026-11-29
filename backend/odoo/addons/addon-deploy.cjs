const fs = require('node:fs');
const path = require('node:path');

function registerAddonDeployment({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
  backupSource,
}) {
  if (typeof backupSource !== 'string') {
    throw new Error('The backup registration must return its worker source.');
  }

  const encode = (value) => Buffer.from(value).toString('base64');

  const clean = (value) => value.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

  const deployment = clean(fs.readFileSync(path.join(__dirname, './addon-deploy.py'), 'utf8'));

  const marker = '\nif __name__ == "__main__":';
  const position = deployment.indexOf(marker);

  if (position < 0 || position !== deployment.lastIndexOf(marker)) {
    throw new Error('Deployment entry point was not found uniquely.');
  }

  const extension = ['./module-upgrade-checks.py', './module-upgrades.py']
    .map((name) => clean(fs.readFileSync(path.join(__dirname, name), 'utf8')))
    .join('\n');

  const source =
    `BACKUP_SOURCE="${encode(backupSource)}"\n` +
    `GIT_SOURCE="${encode(fs.readFileSync(path.join(__dirname, './addon-check.py')))}"\n` +
    deployment.slice(0, position) +
    '\n' +
    extension +
    '\n' +
    deployment.slice(position);

  async function operate(userId, input, action) {
    const row = db
      .prepare(
        `
      SELECT * FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `,
      )
      .get(input.id, userId);

    if (!row || row.status !== 'ready') {
      throw new Error('Open a ready instance that you own.');
    }

    if (input.rollbackTest !== undefined && typeof input.rollbackTest !== 'boolean') {
      throw new Error('Invalid rollback test flag.');
    }

    if (input.failureTest !== undefined && typeof input.failureTest !== 'boolean') {
      throw new Error('Invalid module failure test flag.');
    }

    const payload = {
      id: row.id,
      action,
      reviewed: input.reviewed === true,
      failureTest: action === 'moduleStart' && input.failureTest === true,
      rollbackTest: action === 'start' && input.rollbackTest === true,
    };

    for (const key of ['name', 'previous', 'target', 'jobId']) {
      const value = input[key] ?? '';

      if (typeof value !== 'string' || value.length > 100) {
        throw new Error('Invalid deployment request.');
      }

      payload[key] = value;
    }

    if (action === 'moduleStart') {
      const moduleAction = input.moduleAction ?? 'upgrade';

      if (!['install', 'upgrade'].includes(moduleAction)) {
        throw new Error('Choose install or upgrade.');
      }

      payload.moduleAction = moduleAction;

      if (
        !Array.isArray(input.modules) ||
        !input.modules.length ||
        input.modules.length > 20 ||
        input.modules.some(
          (name) =>
            typeof name !== 'string' ||
            !/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(name) ||
            name === 'all',
        )
      ) {
        throw new Error('Select 1–20 installed custom modules.');
      }

      payload.modules = [...new Set(input.modules)];
    }

    const server = ownedServer(userId, row.server_id);
    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const script =
      'import base64,json\n' +
      `PAYLOAD=json.loads(base64.b64decode("${encode(JSON.stringify(payload))}"))\n` +
      `WORKER_SOURCE="${encode(source)}"\n` +
      source;

    const result = await probe(server, credentials, server.fingerprint, script, 120000);

    assertSession(userId);

    if (!result.metrics.success) {
      throw new Error(result.metrics.error || 'Deployment request failed.');
    }

    return result.metrics.data;
  }

  handle('moduleUpgradeInfo', (user, input) => operate(user, input, 'moduleInfo'));

  handle('upgradeInstanceModules', (user, input) => operate(user, input, 'moduleStart'));

  handle('addonDeployments', (user, input) => operate(user, input, 'status'));

  handle('deployAddonRevision', (user, input) => operate(user, input, 'start'));

  handle('recoverAddonDeployment', (user, input) => operate(user, input, 'recover'));
}

module.exports = { registerAddonDeployment };
