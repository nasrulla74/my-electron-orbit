const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbit', {
  accounting: {
    getContext: (input) => ipcRenderer.invoke('accounting:getContext', input),
    listTransactions: (input) => ipcRenderer.invoke('accounting:listTransactions', input),
    getCatalogue: (input) => ipcRenderer.invoke('accounting:getCatalogue', input),
    getTransaction: (input) => ipcRenderer.invoke('accounting:getTransaction', input),
  },
  agents: {
    list: () => ipcRenderer.invoke('agents:list'),
    get: (input) => ipcRenderer.invoke('agents:get', input),
    activity: (input) => ipcRenderer.invoke('agents:activity', input),
    saveConfig: (input) => ipcRenderer.invoke('agents:saveConfig', input),
    listCompanies: (input) => ipcRenderer.invoke('agents:listCompanies', input),
    assignCompany: (input) => ipcRenderer.invoke('agents:assignCompany', input),
    revokeCompany: (input) => ipcRenderer.invoke('agents:revokeCompany', input),
    listKnowledgeSources: () => ipcRenderer.invoke('agents:listKnowledgeSources'),
    importKnowledgePdf: (input) => ipcRenderer.invoke('agents:importKnowledgePdf', input),
    syncKnowledgeSource: (input) => ipcRenderer.invoke('agents:syncKnowledgeSource', input),
    listKnowledgeSyncRuns: (input = {}) =>
      ipcRenderer.invoke('agents:listKnowledgeSyncRuns', input),
    listKnowledgeVersions: (input) => ipcRenderer.invoke('agents:listKnowledgeVersions', input),
    extractKnowledgeVersion: (input) => ipcRenderer.invoke('agents:extractKnowledgeVersion', input),
    getKnowledgePage: (input) => ipcRenderer.invoke('agents:getKnowledgePage', input),
    searchKnowledge: (input) => ipcRenderer.invoke('agents:searchKnowledge', input),
    reviewKnowledgeVersion: (input) => ipcRenderer.invoke('agents:reviewKnowledgeVersion', input),

    listKnowledgeReviews: (input) => ipcRenderer.invoke('agents:listKnowledgeReviews', input),
    updateKnowledgeEffectivePeriod: (input) =>
      ipcRenderer.invoke('agents:updateKnowledgeEffectivePeriod', input),
    supersedeKnowledgeVersion: (input) =>
      ipcRenderer.invoke('agents:supersedeKnowledgeVersion', input),
  },

  current: () => ipcRenderer.invoke('auth:current'),
  signup: (input) => ipcRenderer.invoke('auth:signup', input),
  login: (input) => ipcRenderer.invoke('auth:login', input),
  logout: () => ipcRenderer.invoke('auth:logout'),

  business: {
    company: {
      get: () => ipcRenderer.invoke('business:company:get'),

      update: (input) => ipcRenderer.invoke('business:company:update', input),
    },
    contacts: {
      list: (customerId) =>
        ipcRenderer.invoke('business:contacts:list', {
          customerId,
        }),

      get: (customerId, contactId) =>
        ipcRenderer.invoke('business:contacts:get', {
          customerId,
          contactId,
        }),

      create: (customerId, input) =>
        ipcRenderer.invoke('business:contacts:create', {
          ...input,
          customerId,
        }),

      update: (customerId, contactId, input) =>
        ipcRenderer.invoke('business:contacts:update', {
          ...input,
          customerId,
          contactId,
        }),

      setPrimary: (customerId, contactId) =>
        ipcRenderer.invoke('business:contacts:set-primary', {
          customerId,
          contactId,
        }),

      remove: (customerId, contactId) =>
        ipcRenderer.invoke('business:contacts:remove', {
          customerId,
          contactId,
        }),
    },
    addresses: {
      list: (customerId) =>
        ipcRenderer.invoke('business:addresses:list', {
          customerId,
        }),

      get: (customerId, addressId) =>
        ipcRenderer.invoke('business:addresses:get', {
          customerId,
          addressId,
        }),

      create: (customerId, input) =>
        ipcRenderer.invoke('business:addresses:create', {
          ...input,
          customerId,
        }),

      update: (customerId, addressId, input) =>
        ipcRenderer.invoke('business:addresses:update', {
          ...input,
          customerId,
          addressId,
        }),

      setDefault: (customerId, addressId) =>
        ipcRenderer.invoke('business:addresses:set-default', {
          customerId,
          addressId,
        }),

      remove: (customerId, addressId) =>
        ipcRenderer.invoke('business:addresses:remove', {
          customerId,
          addressId,
        }),
    },
    documents: {
      list: (customerId, input = {}) =>
        ipcRenderer.invoke('business:documents:list', {
          ...input,
          customerId,
        }),

      get: (customerId, documentId) =>
        ipcRenderer.invoke('business:documents:get', {
          customerId,
          documentId,
        }),

      create: (customerId, input) =>
        ipcRenderer.invoke('business:documents:create', {
          ...input,
          customerId,
        }),

      update: (customerId, documentId, input) =>
        ipcRenderer.invoke('business:documents:update', {
          ...input,
          customerId,
          documentId,
        }),

      archive: (customerId, documentId) =>
        ipcRenderer.invoke('business:documents:archive', {
          customerId,
          documentId,
        }),

      restore: (customerId, documentId) =>
        ipcRenderer.invoke('business:documents:restore', {
          customerId,
          documentId,
        }),

      versions: (customerId, documentId) =>
        ipcRenderer.invoke('business:documents:versions', {
          customerId,
          documentId,
        }),

      upload: (customerId, documentId, input = {}) =>
        ipcRenderer.invoke('business:documents:upload', {
          ...input,
          customerId,
          documentId,
        }),

      preview: (customerId, documentId, versionId) =>
        ipcRenderer.invoke('business:documents:preview', {
          customerId,
          documentId,
          versionId,
        }),

      download: (customerId, documentId, versionId) =>
        ipcRenderer.invoke('business:documents:download', {
          customerId,
          documentId,
          versionId,
        }),
    },
    serviceCategories: {
      list: (input = {}) => ipcRenderer.invoke('business:service-categories:list', input),

      get: (id) => ipcRenderer.invoke('business:service-categories:get', { id }),

      create: (input) => ipcRenderer.invoke('business:service-categories:create', input),

      update: (id, input) =>
        ipcRenderer.invoke('business:service-categories:update', { ...input, id }),

      changeStatus: (id, status) =>
        ipcRenderer.invoke('business:service-categories:change-status', { id, status }),
    },
    services: {
      list: (input = {}) => ipcRenderer.invoke('business:services:list', input),

      get: (id) => ipcRenderer.invoke('business:services:get', { id }),

      create: (input) => ipcRenderer.invoke('business:services:create', input),

      update: (id, input) => ipcRenderer.invoke('business:services:update', { ...input, id }),

      changeStatus: (id, status) =>
        ipcRenderer.invoke('business:services:change-status', { id, status }),

      prices: (id) => ipcRenderer.invoke('business:services:prices', { id }),

      setPrice: (id, currency, salePriceMinor) =>
        ipcRenderer.invoke('business:services:set-price', {
          id,
          currency,
          sale_price_minor: salePriceMinor,
        }),
    },
    customers: {
      list: (input = {}) => ipcRenderer.invoke('business:customers:list', input),

      get: (id) => ipcRenderer.invoke('business:customers:get', { id }),

      create: (input) => ipcRenderer.invoke('business:customers:create', input),

      update: (id, input) =>
        ipcRenderer.invoke('business:customers:update', {
          ...input,
          id,
        }),

      archive: (id) => ipcRenderer.invoke('business:customers:archive', { id }),

      restore: (id) => ipcRenderer.invoke('business:customers:restore', { id }),

      changeStatus: (id, status) =>
        ipcRenderer.invoke('business:customers:change-status', {
          id,
          status,
        }),
    },
    sales: {
      list: (input = {}) => ipcRenderer.invoke('business:sales:list', input),

      get: (id) => ipcRenderer.invoke('business:sales:get', { id }),

      create: (input) => ipcRenderer.invoke('business:sales:create', input),

      update: (id, input) => ipcRenderer.invoke('business:sales:update', { ...input, id }),

      markSent: (id) => ipcRenderer.invoke('business:sales:mark-sent', { id }),

      confirm: (id) => ipcRenderer.invoke('business:sales:confirm', { id }),

      cancel: (id) => ipcRenderer.invoke('business:sales:cancel', { id }),

      calculate: (lines) => ipcRenderer.invoke('business:sales:calculate', { lines }),
    },
    invoices: {
      list: (input = {}) => ipcRenderer.invoke('business:invoices:list', input),

      get: (id) => ipcRenderer.invoke('business:invoices:get', { id }),

      create: (input) => ipcRenderer.invoke('business:invoices:create', input),

      update: (id, input) => ipcRenderer.invoke('business:invoices:update', { ...input, id }),

      cancel: (id) => ipcRenderer.invoke('business:invoices:cancel', { id }),

      fromSale: (orderId, input = {}) =>
        ipcRenderer.invoke('business:invoices:from-sale', { ...input, orderId }),

      calculate: (lines) => ipcRenderer.invoke('business:invoices:calculate', { lines }),
    },
  },

  chat: {
    list: () => ipcRenderer.invoke('chat:list'),

    get: (id) => ipcRenderer.invoke('chat:get', { id }),

    send: (input) => ipcRenderer.invoke('chat:send', input),

    stop: (id) => ipcRenderer.invoke('chat:stop', { id }),

    onUpdate: (callback) => {
      const listener = (_event, value) => callback(value);

      ipcRenderer.on('chat:update', listener);

      return () => {
        ipcRenderer.removeListener('chat:update', listener);
      };
    },
  },

  family: Object.fromEntries(
    [
      'trees',
      'createTree',
      'list',
      'get',
      'save',
      'archive',
      'saveField',
      'access',
      'setAccess',
      'audit',
      'graph',
      'saveRelationship',
      'removeRelationship',
      'organizationRecords',
      'saveAddress',
      'saveHousehold',
      'saveAddressLink',
      'moveHouseholdMember',
      'correctHouseholdPeriod',
      'saveFamilyEvent',
      'familyEvents',
      'familyLocations',
      'organizationSummary',
      'recordTreeExport',
      'documentSummary',
      'listDocuments',
      'getDocument',
      'saveDocument',
      'uploadDocumentFile',
      'documentImage',
      'saveDocumentFile',
      'reminderSettings',
      'saveReminderSettings',
      'testDocumentReminder',
    ].map((method) => [method, (input) => ipcRenderer.invoke('family:' + method, input)]),
  ),
  invoices: {
    remove: (input) => ipcRenderer.invoke('invoices:remove', input),
    textSource: (input) => ipcRenderer.invoke('invoices:textSource', input),
    recoverAttachment: (input) => ipcRenderer.invoke('invoices:recoverAttachment', input),
    source: (input) => ipcRenderer.invoke('invoices:source', input),
    prepare: (input) => ipcRenderer.invoke('invoices:prepare', input),
    commit: (input) => ipcRenderer.invoke('invoices:commit', input),
    connections: (input) => ipcRenderer.invoke('invoices:connections', input),
    saveConnection: (input) => ipcRenderer.invoke('invoices:saveConnection', input),
    options: (input) => ipcRenderer.invoke('invoices:options', input),
    lookup: (input) => ipcRenderer.invoke('invoices:lookup', input),
    scan: (input) => ipcRenderer.invoke('invoices:scan', input),
    history: (input) => ipcRenderer.invoke('invoices:history', input),
    get: (input) => ipcRenderer.invoke('invoices:get', input),
    refresh: (input) => ipcRenderer.invoke('invoices:refresh', input),
    createDraft: (input) => ipcRenderer.invoke('invoices:createDraft', input),
    post: (input) => ipcRenderer.invoke('invoices:post', input),
    listWorkflows: (input) => ipcRenderer.invoke('invoices:listWorkflows', input),
    getWorkflow: (input) => ipcRenderer.invoke('invoices:getWorkflow', input),
    saveWorkflow: (input) => ipcRenderer.invoke('invoices:saveWorkflow', input),
    archiveWorkflow: (input) => ipcRenderer.invoke('invoices:archiveWorkflow', input),
    workflowHistory: (input) => ipcRenderer.invoke('invoices:workflowHistory', input),
    extractWorkflow: (input) => ipcRenderer.invoke('invoices:extractWorkflow', input),
    saveWorkflowReview: (input) => ipcRenderer.invoke('invoices:saveWorkflowReview', input),
  },
  expiry: {
    routes: (input) => ipcRenderer.invoke('expiry:routes', input),
    customers: (input) => ipcRenderer.invoke('expiry:customers', input),
    saveRoute: (input) => ipcRenderer.invoke('expiry:saveRoute', input),
    removeRoute: (input) => ipcRenderer.invoke('expiry:removeRoute', input),
    list: () => ipcRenderer.invoke('expiry:list'),
    remove: (input) => ipcRenderer.invoke('expiry:remove', input),
    save: (input) => ipcRenderer.invoke('expiry:save', input),
    chats: (input) => ipcRenderer.invoke('expiry:chats', input),
    preview: (input) => ipcRenderer.invoke('expiry:preview', input),
    testTelegram: (input) => ipcRenderer.invoke('expiry:testTelegram', input),
  },

  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    save: (input) => ipcRenderer.invoke('tasks:save', input),
    toggle: (input) => ipcRenderer.invoke('tasks:toggle', input),
    run: (input) => ipcRenderer.invoke('tasks:run', input),
    stop: (input) => ipcRenderer.invoke('tasks:stop', input),
    remove: (input) => ipcRenderer.invoke('tasks:remove', input),
    history: (id) => ipcRenderer.invoke('tasks:history', { id }),
    result: (id) => ipcRenderer.invoke('tasks:result', { id }),
  },

  ai: {
    list: () => ipcRenderer.invoke('ai:list'),

    save: (input) => ipcRenderer.invoke('ai:save', input),

    test: (input) => ipcRenderer.invoke('ai:test', input),

    select: (input) => ipcRenderer.invoke('ai:select', input),

    remove: (input) => ipcRenderer.invoke('ai:remove', input),
  },

  library: {
    list: () => ipcRenderer.invoke('library:list'),

    get: (id) => ipcRenderer.invoke('library:get', { id }),

    create: (input) => ipcRenderer.invoke('library:create', input),

    update: (input) => ipcRenderer.invoke('library:update', input),

    importFiles: (input) => ipcRenderer.invoke('library:import', input),

    reveal: (id) => ipcRenderer.invoke('library:reveal', { id }),

    delete: (id) => ipcRenderer.invoke('library:delete', { id }),

    pastePhoto: (parentId) => ipcRenderer.invoke('library:pastePhoto', { parentId }),

    copyPhoto: (id) => ipcRenderer.invoke('library:copyPhoto', { id }),
  },

  python: {
    info: () => ipcRenderer.invoke('python:info'),

    chooseInterpreter: () => ipcRenderer.invoke('python:chooseInterpreter'),

    run: (code) => ipcRenderer.invoke('python:run', { code }),

    stop: () => ipcRenderer.invoke('python:stop'),
  },

  servers: {
    list: () => ipcRenderer.invoke('servers:list'),

    chooseKey: () => ipcRenderer.invoke('servers:chooseKey'),

    test: (input) => ipcRenderer.invoke('servers:test', input),

    save: (input) => ipcRenderer.invoke('servers:save', input),

    metrics: (id) => ipcRenderer.invoke('servers:metrics', { id }),

    remove: (id) => ipcRenderer.invoke('servers:remove', { id }),

    discoverOdoo: (id) => ipcRenderer.invoke('servers:discoverOdoo', { id }),

    listOdoo: (id) => ipcRenderer.invoke('servers:listOdoo', { id }),

    registerOdoo: (input) => ipcRenderer.invoke('servers:registerOdoo', input),

    odooDetails: (id) => ipcRenderer.invoke('servers:odooDetails', { id }),

    odooAction: (id, action) => ipcRenderer.invoke('servers:odooAction', { id, action }),

    odooPreflight: (id) => ipcRenderer.invoke('servers:odooPreflight', { id }),

    prepareOdoo16: (id) => ipcRenderer.invoke('servers:prepareOdoo16', { id }),

    runtimeCatalogue: (id) => ipcRenderer.invoke('servers:runtimeCatalogue', { id }),

    runtimeCheck: (id) => ipcRenderer.invoke('servers:runtimeCheck', { id }),

    runtimeAction: (id, action, version = '') =>
      ipcRenderer.invoke('servers:runtimeAction', {
        id,
        action,
        version,
      }),
    containerInstances: (id) => ipcRenderer.invoke('servers:containerInstances', { id }),

    createContainerInstance: (input) =>
      ipcRenderer.invoke('servers:createContainerInstance', input),

    containerDetails: (id) => ipcRenderer.invoke('servers:containerDetails', { id }),

    containerAction: (id, action) =>
      ipcRenderer.invoke('servers:containerAction', {
        id,
        action,
      }),
    openOdoo: (id) => ipcRenderer.invoke('servers:openOdoo', { id }),

    odooTunnelStatus: (id) => ipcRenderer.invoke('servers:odooTunnelStatus', { id }),

    closeOdoo: (id) => ipcRenderer.invoke('servers:closeOdoo', { id }),
    instanceSettings: (id) => ipcRenderer.invoke('servers:instanceSettings', { id }),

    cloneInstanceAddons: (input) => ipcRenderer.invoke('servers:cloneInstanceAddons', input),

    saveInstanceConfig: (input) => ipcRenderer.invoke('servers:saveInstanceConfig', input),

    resetInstanceMaster: (input) => ipcRenderer.invoke('servers:resetInstanceMaster', input),
    instanceBackups: (id) => ipcRenderer.invoke('servers:instanceBackups', { id }),

    createInstanceBackup: (id, mode) =>
      ipcRenderer.invoke('servers:createInstanceBackup', {
        id,
        mode,
      }),
    recoverR2: (id, backupId) => ipcRenderer.invoke('servers:recoverR2', { id, backupId }),
    downloadInstanceBackup: (id, backupId) =>
      ipcRenderer.invoke('servers:downloadInstanceBackup', {
        id,
        backupId,
      }),
    startBackupRestore: (input) => ipcRenderer.invoke('servers:startBackupRestore', input),

    instanceRestores: (id) => ipcRenderer.invoke('servers:instanceRestores', { id }),

    backupSchedule: (id) => ipcRenderer.invoke('servers:backupSchedule', { id }),

    saveBackupSchedule: (id, settings) =>
      ipcRenderer.invoke('servers:saveBackupSchedule', { id, settings }),

    runBackupSchedule: (id) => ipcRenderer.invoke('servers:runBackupSchedule', { id }),
    r2Status: (id) => ipcRenderer.invoke('servers:r2Status', { id }),

    saveR2: (id, settings) => ipcRenderer.invoke('servers:saveR2', { id, settings }),

    instanceDeletePlan: (id, removeData) =>
      ipcRenderer.invoke('servers:instanceDeletePlan', { id, removeData }),

    deleteContainerInstance: (input) =>
      ipcRenderer.invoke('servers:deleteContainerInstance', input),
    domainStatus: (id) => ipcRenderer.invoke('servers:domainStatus', { id }),

    checkDomain: (input) => ipcRenderer.invoke('servers:checkDomain', input),

    setupDomain: (input) => ipcRenderer.invoke('servers:setupDomain', input),

    testDomainRenewal: (id) => ipcRenderer.invoke('servers:testDomainRenewal', { id }),

    removeDomain: (input) => ipcRenderer.invoke('servers:removeDomain', input),

    openDomain: (id) => ipcRenderer.invoke('servers:openDomain', { id }),

    uploadLocalOdooBackup: (serverId) =>
      ipcRenderer.invoke('servers:uploadLocalOdooBackup', { serverId }),

    localBackupImports: (serverId) =>
      ipcRenderer.invoke('servers:localBackupImports', { serverId }),

    localBackupImportStatus: (id) => ipcRenderer.invoke('servers:localBackupImportStatus', { id }),

    cancelLocalBackupUpload: (id) => ipcRenderer.invoke('servers:cancelLocalBackupUpload', { id }),

    onLocalBackupUploadProgress: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('backup:upload-progress', listener);

      return () => {
        ipcRenderer.removeListener('backup:upload-progress', listener);
      };
    },

    checkAddonRevision: (id, name) =>
      ipcRenderer.invoke('servers:checkAddonRevision', {
        id,
        name,
      }),
    addonDeployments: (id) => ipcRenderer.invoke('servers:addonDeployments', { id }),

    deployAddonRevision: (input) => ipcRenderer.invoke('servers:deployAddonRevision', input),

    recoverAddonDeployment: (input) => ipcRenderer.invoke('servers:recoverAddonDeployment', input),

    moduleUpgradeInfo: (id, jobId = '') =>
      ipcRenderer.invoke('servers:moduleUpgradeInfo', {
        id,
        jobId,
      }),

    upgradeInstanceModules: (input) => ipcRenderer.invoke('servers:upgradeInstanceModules', input),

    instancePerformanceJobs: (id) => ipcRenderer.invoke('servers:instancePerformanceJobs', { id }),

    applyInstancePerformance: (input) =>
      ipcRenderer.invoke('servers:applyInstancePerformance', input),

    recoverInstancePerformance: (input) =>
      ipcRenderer.invoke('servers:recoverInstancePerformance', input),

    startLocalBackupRestore: (input) =>
      ipcRenderer.invoke('servers:startLocalBackupRestore', input),

    reinspectLocalBackupImport: (id) =>
      ipcRenderer.invoke('servers:reinspectLocalBackupImport', { id }),

    localBackupRestores: (id) => ipcRenderer.invoke('servers:localBackupRestores', { id }),
    localBackupSourceInstances: (id) =>
      ipcRenderer.invoke('servers:localBackupSourceInstances', { id }),

    checkLocalBackupSources: (input) =>
      ipcRenderer.invoke('servers:checkLocalBackupSources', input),

    uploadR2: (id, backupId) => ipcRenderer.invoke('servers:uploadR2', { id, backupId }),

    onBackupDownloadProgress: (callback) => {
      const listener = (_event, payload) => callback(payload);

      ipcRenderer.on('backup:download-progress', listener);

      return () => {
        ipcRenderer.removeListener('backup:download-progress', listener);
      };
    },
  },
});
