const path = require('node:path');
const { createTaskEngine } = require('./task-engine.cjs');
const { streamReply } = require('../ai/chat-provider.cjs');
const { createExpiryService } = require('./expiry-service.cjs');

function registerTasks({ app, ipcMain, auth, ai, safeStorage, isTrustedRequest }, stream = streamReply) {
  let engine;
  const expiry = createExpiryService({ app, ipcMain, auth, safeStorage, isTrustedRequest,
    onChange: userId => engine?.cancelProvider(userId, 'odoo_expiry') });
  engine = createTaskEngine({
    filename: path.join(app.getPath('userData'), 'orbit.sqlite'),
    currentUser: () => auth.current(),
    timeoutForTask: task => task.provider === 'odoo_expiry' ? 900000 : 180000,
    validateConnection(userId, provider, model, prompt, input) {
      if (provider === 'odoo_expiry') {
        if (input.kind === 'interval' && Number(input.minutes) !== 1440) throw new Error('Use a daily interval of 1440 minutes for expiry checks.');
        expiry.validate(userId, model, prompt);
        return;
      }
      if (!['openai', 'xai', 'anthropic', 'gemini'].includes(provider) || typeof model !== 'string' || !model) {
        throw new Error('Choose a configured provider and model.');
      }
      const connection = ai.getConnection(userId, provider, model);
      connection.key = '';
    },
    async execute(task, signal, onDelta) {
      if (task.provider === 'odoo_expiry') return expiry.execute(task, signal, onDelta);
      const connection = ai.getConnection(task.user_id, task.provider, task.model);
      try {
        return await stream({ ...connection, signal, onDelta,
          messages: [{ role: 'user', content: task.prompt }] });
      } finally { connection.key = ''; }
    },
  });
  let warning = '';
  const timer = setInterval(() => {
    try { engine.tick(); warning = ''; }
    catch { warning = 'Scheduler could not check due tasks. Restart Orbit and review run history.'; }
  }, 1000);
  timer.unref?.();
  for (const [name, action] of Object.entries(engine.actions)) {
    ipcMain.handle(`tasks:${name}`, async (event, input = {}) => {
      if (!isTrustedRequest(event)) return { error: 'Untrusted request.' };
      try {
        const user = auth.current();
        if (!user) throw new Error('Sign in to use scheduled tasks.');
        const data = action(user.id, input);
        return { data, warning };
      } catch (error) { return { error: error.message || 'Scheduled task request failed.' }; }
    });
  }
  return {
    cancelAll: reason => { engine.cancelAll(reason); expiry.cancelAll(); },
    cancelProvider: (userId, provider) => engine.cancelProvider(userId, provider),
    close() { clearInterval(timer); engine.close(); expiry.close(); },
  };
}

module.exports = { registerTasks };
