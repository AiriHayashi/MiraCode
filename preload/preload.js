const { contextBridge, ipcRenderer, webUtils } = require('electron');

const navigationActions = new Set(['file-prev', 'file-next', 'folder-parent', 'folder-child']);

function subscribe(channel, callback) {
  const listener = () => callback();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('mira', {
  callExtensionView: (id,view,kind,target,input) => ipcRenderer.invoke('extensions:view-call',id,view,kind,target,input),
  pickExtensionMedia: (id, mode) => ipcRenderer.invoke('extensions:pick-media', id, mode),
  reportStartupError: message => { ipcRenderer.invoke('mira:startup-error', message).catch(() => {}); },
  localIntegrationStatus: () => ipcRenderer.invoke('integration:status'),
  changeLocalIntegration: (enabled, rotate) => ipcRenderer.invoke('integration:change', enabled, rotate),
  onLocalIntegrationAction: callback => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('integration:action', listener);
    return () => ipcRenderer.removeListener('integration:action', listener);
  },
  githubAccount: () => ipcRenderer.invoke('github:account'),
  githubOpenDevicePage: () => ipcRenderer.invoke('github:open-device-page'),
  githubLogin: (cols, rows) => ipcRenderer.invoke('github:login', cols, rows),
  gitRemote: (id) => ipcRenderer.invoke('git:remote', id),
  gitSetRemote: (id, url) => ipcRenderer.invoke('git:set-remote', id, url),
  gitPush: (id) => ipcRenderer.invoke('git:push', id),
  gitPull: (id) => ipcRenderer.invoke('git:pull', id),
  openPanelWindow: (panel, projectId) => ipcRenderer.invoke('window:panel', panel, projectId),
  setWindowProject: id => ipcRenderer.invoke('window:active-project', id),
  detachEditorTab: (project, tab) => ipcRenderer.invoke('window:detach-editor-tab', project, tab),
  newWindow: () => ipcRenderer.invoke('window:new'),
  openAppSettings: () => ipcRenderer.invoke('window:settings'),
  closeAppSettings: () => ipcRenderer.invoke('window:close-settings'),
  readAppSettings: () => ipcRenderer.invoke('settings:app-read'),
  writeAppSettings: settings => ipcRenderer.invoke('settings:app-write', settings),
  onAppSettingsChanged: callback => subscribe('settings:app-changed', callback),
  onExtensionsChanged: callback => subscribe('extensions:changed', callback),
  readSettings: (id) => ipcRenderer.invoke('settings:read', id),
  writeSettings: (id, settings) => ipcRenderer.invoke('settings:write', id, settings),
  setWindowOpacity: (opacity) => ipcRenderer.invoke('settings:window-opacity', opacity),
  copyExtensionMarketUrl: () => ipcRenderer.invoke('catalog:copy-market-url'),
  openExtensionMarket: () => ipcRenderer.invoke('catalog:open-market'),
  onCatalogChanged: callback => subscribe('catalog:changed', callback),
  listCatalog: url => ipcRenderer.invoke('catalog:list', url),
  installCatalogItem: entry => ipcRenderer.invoke('catalog:install', entry),
  listThemes: () => ipcRenderer.invoke('themes:list'),
  importTheme: () => ipcRenderer.invoke('themes:import'),
  readTheme: (id) => ipcRenderer.invoke('themes:read', id),
  removeTheme: (id) => ipcRenderer.invoke('themes:remove', id),
  trustExtensionKey: () => ipcRenderer.invoke('extensions:trust-key'),
  listExtensions: () => ipcRenderer.invoke('extensions:list'),
  installExtension: () => ipcRenderer.invoke('extensions:install'),
  removeExtension: (id) => ipcRenderer.invoke('extensions:remove', id),
  setExtensionEnabled: (id, enabled) => ipcRenderer.invoke('extensions:enabled', id, enabled),
  readExtensionView: (id, view, state) => ipcRenderer.invoke('extensions:view', id, view, state),
  openExtensionWindow: (id, view, instance) => ipcRenderer.invoke('extensions:open-window', id, view, instance),
  onExtensionWindowClosed: callback => {
    const listener = (_event, instance) => callback(instance);
    ipcRenderer.on('extensions:window-closed', listener);
    return () => ipcRenderer.removeListener('extensions:window-closed', listener);
  },
  runExtensionCommand: (id, command, input, taskOptions) => ipcRenderer.invoke('extensions:execute', id, command, input, taskOptions),
  cancelAiTask: token => ipcRenderer.invoke('extensions:cancel-ai', token),
  onExtensionMessage: (callback) => { const listener = (_event, value) => callback(value); ipcRenderer.on('extensions:message', listener); return () => ipcRenderer.removeListener('extensions:message', listener); },
  gitOperations: id => ipcRenderer.invoke('git:operations', id),
  gitOperate: (id, operation, value) => ipcRenderer.invoke('git:operate', id, operation, value),
  gitStatus: (id) => ipcRenderer.invoke('git:status', id),
  gitInit: (id) => ipcRenderer.invoke('git:init', id),
  gitStage: (id, paths) => ipcRenderer.invoke('git:stage', id, paths),
  gitUnstage: (id, paths) => ipcRenderer.invoke('git:unstage', id, paths),
  gitCommit: (id, message) => ipcRenderer.invoke('git:commit', id, message),
  setupNeeded: () => ipcRenderer.invoke('setup:needed'),
  completeSetup: theme => ipcRenderer.invoke('setup:complete', theme),
  gitLineDiff: (id, file) => ipcRenderer.invoke('git:line-diff', id, file),
  gitStageLines: (id, file, fingerprint, lines) => ipcRenderer.invoke('git:stage-lines', id, file, fingerprint, lines),
  gitGraph: id => ipcRenderer.invoke('git:graph', id),
  gitWorktrees: id => ipcRenderer.invoke('git:worktrees', id),
  gitWorktreeAdd: (id, branch) => ipcRenderer.invoke('git:worktree-add', id, branch),
  gitWorktreeOpen: (id, directory) => ipcRenderer.invoke('git:worktree-open', id, directory),
  gitWorktreeRemove: (id, directory) => ipcRenderer.invoke('git:worktree-remove', id, directory),
  gitConflict: (id, file) => ipcRenderer.invoke('git:conflict', id, file),
  gitResolve: (id, file, fingerprint, content) => ipcRenderer.invoke('git:resolve', id, file, fingerprint, content),
  gitFileHistory: (id, file) => ipcRenderer.invoke('git:file-history', id, file),
  gitFileRevision: (id, file, hash) => ipcRenderer.invoke('git:file-revision', id, file, hash),
  gitEditorBase: (id, file) => ipcRenderer.invoke('git:editor-base', id, file),
  readLocale: () => ipcRenderer.invoke('locale:read'),
  chooseLocale: id => ipcRenderer.invoke('locale:select', id),
  onLocaleChanged: callback => subscribe('locale:changed', callback),
  debugExtension: (id, cols, rows, file, extension) => ipcRenderer.invoke('debug:extension', id, cols, rows, file, extension),
  debugGuiStart: (project, file, lines, extension) => ipcRenderer.invoke('debug:gui-start', project, file, lines, extension),
  debugGuiState: () => ipcRenderer.invoke('debug:gui-state'),
  debugGuiCommand: (action, lines) => ipcRenderer.invoke('debug:gui-command', action, lines),
  debugNode: (id, cols, rows, file) => ipcRenderer.invoke('debug:node', id, cols, rows, file),
  gitDiff: (id, file, staged) => ipcRenderer.invoke('git:diff', id, file, staged),
  terminalArchives: (projectId) => ipcRenderer.invoke('terminal:archives', projectId),
  terminalArchiveRead: (projectId, id) => ipcRenderer.invoke('terminal:archive-read', projectId, id),
  terminalTask: (projectId, cols, rows, command) => ipcRenderer.invoke('terminal:task', projectId, cols, rows, command),
  terminalOpen: (projectId, cols, rows) => ipcRenderer.invoke('terminal:open', projectId, cols, rows),
  terminalWrite: (sessionId, data) => ipcRenderer.invoke('terminal:write', sessionId, data),
  terminalResize: (sessionId, cols, rows) => ipcRenderer.invoke('terminal:resize', sessionId, cols, rows),
  terminalClose: (sessionId) => ipcRenderer.invoke('terminal:close', sessionId),
  onTerminalData: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('mira:pty-data', listener);
    return () => ipcRenderer.removeListener('mira:pty-data', listener);
  },
  onTerminalExit: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('mira:pty-exit', listener);
    return () => ipcRenderer.removeListener('mira:pty-exit', listener);
  },
  ping: () => ipcRenderer.invoke('mira:ping'),
  createProject: () => ipcRenderer.invoke('project:create'),
  recentProjects: () => ipcRenderer.invoke('project:recent'),
  forgetProject: root => ipcRenderer.invoke('project:forget', root),
  reopenProject: root => ipcRenderer.invoke('project:reopen', root),
  rememberProjectFile: (id, file) => ipcRenderer.invoke('project:remember-file', id, file),
  restoreProjectFile: (id, mode) => ipcRenderer.invoke('project:restore-file', id, mode),
  openProject: () => ipcRenderer.invoke('project:open'),
  importDroppedItems: (id, relative, files) => ipcRenderer.invoke('project:import-dropped',id,relative,
    files.map(file=>webUtils.getPathForFile(file)).filter(Boolean)),
  readTree: (id, relative = '') => ipcRenderer.invoke('project:tree', id, relative),
  searchProject: (id, query) => ipcRenderer.invoke('project:search', id, query),
  applyWorkspaceAction: (id, operation, expected, saved) => ipcRenderer.invoke('assistant:workspace-action', id, operation, expected, saved),
  readFile: (id, relative) => ipcRenderer.invoke('file:read', id, relative),
  readPreview: (id, relative) => ipcRenderer.invoke('file:preview', id, relative),
  saveFile: (id, relative, content, expected) => ipcRenderer.invoke('file:save', id, relative, content, expected),
  createFile: (id, parent, name) => ipcRenderer.invoke('file:create', id, parent, name),
  createFolder: (id, parent, name) => ipcRenderer.invoke('folder:create', id, parent, name),
  moveItem: (id, source, destination) => ipcRenderer.invoke('item:move', id, source, destination),
  renameItem: (id, source, name) => ipcRenderer.invoke('item:rename', id, source, name),
  copyItem: (id, source, destination) => ipcRenderer.invoke('item:copy', id, source, destination),
  trashItem: (id, relative) => ipcRenderer.invoke('item:trash', id, relative),
  onEditorMenuAction: callback => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('menu:editor-action', listener);
    return () => ipcRenderer.removeListener('menu:editor-action', listener);
  },
  onNavigationShortcut: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('callback must be a function');
    const listener = (_event, action) => {
      if (navigationActions.has(action)) callback(action);
    };
    ipcRenderer.on('mira:navigation-shortcut', listener);
    return () => ipcRenderer.removeListener('mira:navigation-shortcut', listener);
  },
});
