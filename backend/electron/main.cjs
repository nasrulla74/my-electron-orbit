const { registerInvoices } = require('../invoices/invoices.cjs');
const { registerFamily } = require('../family/family.cjs');
const {
  dialog: FamilyDocumentDialog,
  Notification: FamilyDocumentNotification,
} = require('electron');

const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, clipboard } = require('electron');

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { createAuth } = require('../core/auth.cjs');
const { registerLibrary } = require('../core/library.cjs');
const { registerPython } = require('../core/python.cjs');
const { registerServers } = require('../servers/servers.cjs');
const { registerAI } = require('../ai/ai-handlers.cjs');
const { registerChat } = require('../ai/chat-handlers.cjs');
const { registerAgents } = require('../agents/agent-handlers.cjs');
const { registerTasks } = require('../tasks/task-handlers.cjs');
const { registerAccounting } = require('../accounting/accounting-handlers.cjs');
const { registerBusiness } = require('../business/business-handlers.cjs');

const isDevelopment = !app.isPackaged && process.argv.includes('--dev');

const developmentUrl = 'http://localhost:5173';

let mainWindow = null;
let auth = null;
let library = null;
let pythonWorkspace = null;
let servers = null;
let ai = null;
let chat = null;
let tasks = null;
let invoices = null;
let familyRecords = null;
let agents = null;
let accounting = null;
let business = null;

if (!app.requestSingleInstanceLock()) app.exit(0);

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

function isTrustedRequest(event) {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame
  ) {
    return false;
  }

  const senderUrl = event.senderFrame.url;

  try {
    if (isDevelopment) {
      return new URL(senderUrl).origin === developmentUrl;
    }

    const expectedUrl = pathToFileURL(path.join(__dirname, '../../dist/index.html')).href;

    return senderUrl === expectedUrl;
  } catch {
    return false;
  }
}

function registerAuthHandlers() {
  const methods = ['current', 'signup', 'login', 'logout'];

  for (const method of methods) {
    ipcMain.handle(`auth:${method}`, async (event, input) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        if (method === 'logout') {
          pythonWorkspace?.stop('Stopped because you logged out.');
          servers?.disconnectAll();
          tasks?.cancelAll();
          invoices?.cancelAll();
          ai?.cancelAll();
        }

        const data = await auth[method](input);

        return { data };
      } catch (error) {
        return {
          error: error.message || 'The request failed.',
        };
      }
    });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 720,
    backgroundColor: '#111216',
    title: 'Orbit Desktop',

    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.on('console-message', (event) => {
    console.error('[Orbit renderer]', event.message, event.sourceId, event.lineNumber);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Orbit renderer exited]', JSON.stringify(details));
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    console.error('[Orbit page load failed]', code, description);
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.setWindowOpenHandler(() => ({
    action: 'deny',
  }));

  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  mainWindow.webContents.session.setPermissionRequestHandler(
    (_webContents, _permission, callback) => {
      callback(false);
    },
  );

  mainWindow.on('closed', () => {
    pythonWorkspace?.stop('Workspace window closed.');
    mainWindow = null;
  });

  if (isDevelopment) {
    mainWindow.loadURL(developmentUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

app.whenReady().then(() => {
  const databasePath = path.join(app.getPath('userData'), 'orbit.sqlite');

  auth = createAuth(databasePath);

  registerAuthHandlers();
  ai = registerAI({
    app,
    ipcMain,
    safeStorage,
    auth,
    isTrustedRequest,
    onConnectionChanged: (userId, provider) => {
      chat?.cancelProvider(userId, provider);
      tasks?.cancelProvider(userId, provider);
    },
  });

  business = registerBusiness({
    app,
    ipcMain,
    auth,
    isTrustedRequest,
  });

  chat = registerChat({
    app,
    ipcMain,
    auth,
    ai,
    isTrustedRequest,
    getWindow: () => mainWindow,
  });

  tasks = registerTasks({
    safeStorage,
    app,
    ipcMain,
    auth,
    ai,
    isTrustedRequest,
  });
  invoices = registerInvoices({ app, ipcMain, auth, safeStorage, isTrustedRequest, ai });
  agents = registerAgents({
    app,
    ipcMain,
    auth,
    isTrustedRequest,
    invoices,
    dialog,
  });

  accounting = registerAccounting({
    app,
    ipcMain,
    auth,
    invoices,
    isTrustedRequest,
  });

  if (process.platform === 'win32') app.setAppUserModelId('com.orbit.desktop');
  familyRecords = registerFamily({
    app,
    ipcMain,
    auth,
    safeStorage,
    isTrustedRequest,
    dialog: FamilyDocumentDialog,
    Notification: FamilyDocumentNotification,
  });

  library = registerLibrary({
    app,
    ipcMain,
    dialog,
    shell,
    safeStorage,
    clipboard,
    auth,
    isTrustedRequest,
    getWindow: () => mainWindow,
  });

  pythonWorkspace = registerPython({
    app,
    ipcMain,
    dialog,
    auth,
    isTrustedRequest,
    getWindow: () => mainWindow,
  });

  servers = registerServers({
    app,
    ipcMain,
    dialog,
    safeStorage,
    shell,
    auth,
    isTrustedRequest,
    getWindow: () => mainWindow,
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  pythonWorkspace?.stop('App closing.');
  servers?.disconnectAll();
  chat?.cancelAll();
  tasks?.cancelAll();
  invoices?.cancelAll();
  ai?.cancelAll();
});

app.on('will-quit', () => {
  servers?.close();
  library?.close();
  accounting?.close();
  agents?.close();
  auth?.close();
  chat?.close();
  invoices?.close();
  business?.close();
  familyRecords?.close();
  tasks?.close();
  ai?.close();
});
