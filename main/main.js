import { configureBrowserGuest } from './browserGuest.mjs';
import { importDroppedItems } from './importDroppedItems.mjs';
import { createLocalIntegration } from './localIntegration.mjs';
import { registerGuiDebug } from './guiDebug.mjs';
import { createGitOperations } from './gitOperations.mjs';
import defaultMessages from '../locales/ja.json';
import { Buffer } from "node:buffer";
import { diffFingerprint, selectedPatch, parseWorktrees } from './gitWorkspace.mjs';
import { app, BrowserWindow, Menu, ipcMain, dialog, shell, clipboard, utilityProcess, safeStorage } from 'electron';
import fs from 'node:fs/promises';
import os from 'node:os';
import { appendFileSync, existsSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { promisify, TextDecoder } from 'node:util';
import { getExtensionView, installExtensionFile, listInstalledExtensions, registerExtensionIpc, stopExtensions } from './extensionManager.mjs';
import { parse as parseMira, serialize as serializeMira, normalize as normalizeMira, defaultsFor } from './miraConfig.mjs';
import { downloadRelease, readCatalog, releaseAsset } from './catalog.mjs';
import { previewExtension } from './extensionPreview.mjs';
import { createProjectMemory } from './projectMemory.mjs';
import { writeDiagnostic } from './diagnostics.mjs';

const diagnoseStartup = process.argv.includes('--mira-diagnose');
const startupTimeOrigin = performance.timeOrigin;
if (process.argv.includes('--mira-clean-profile')) {
  app.setPath('userData', mkdtempSync(path.join(os.tmpdir(), 'miracode-profile-')));
}
if (process.argv.includes('--mira-disable-gpu')) app.disableHardwareAcceleration();

const marketUrl = 'https://miracode-market.creativesardine5.chatgpt.site';
const marketPackages = new Set([
  'Gemini_Assistant.miraext', 'HTML_Live_Preview.miraext', 'Workspace_Tools.miraext', 'Hello_World.miraext',
  'Kyoto_Twilight.mira',
]);
const pendingMarketLinks = [];
let handleMarketLink;
let marketQueue = Promise.resolve();

function receiveMarketLink(link) {
  if (typeof link !== 'string' || !link.startsWith('miracode://')) return;
  if (!handleMarketLink) {
    if (pendingMarketLinks.length < 8) pendingMarketLinks.push(link);
    return;
  }
  marketQueue = marketQueue.then(() => handleMarketLink(link)).catch(error => {
    const window = BrowserWindow.getFocusedWindow();
    const options = { type: 'error', message: menuText("ui.ece8abe6c498"), detail: error.message };
    return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);
  }).catch(error => logDiagnostic('[MiraCode] Marketplace:', error));
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  receiveMarketLink(url);
});

const diagnosticPath = () => path.join(app.getPath('userData'), 'mira-diagnostics.log');
function logStartupError(message) {
  try {
    appendFileSync(diagnosticPath(), `${new Date().toISOString()} [MiraCode] ${message}\n`, 'utf8');
  } catch {
    writeDiagnostic(diagnosticPath, '[MiraCode]', message);
  }
}
const logDiagnostic = (...details) => writeDiagnostic(diagnosticPath, ...details);

const gitExec = promisify(execFile);
const terminalSessions = new Map();
// Terminal output is archived outside the project, under Electron userData.
function terminalLogDir(projectId) {
  const hash = createHash('sha256').update(getRoot(projectId)).digest('hex');
  return path.join(app.getPath('userData'), 'terminal-history', hash);
}
async function archiveList(projectId) {
  const dir = terminalLogDir(projectId);
  try {
    const files = (await fs.readdir(dir)).filter(f => /^[a-f0-9-]{36}\.log$/.test(f));
    const entries = await Promise.all(files.map(async f => {
      const stat = await fs.stat(path.join(dir, f));
      return { id: f.slice(0, -4), date: stat.birthtimeMs || stat.mtimeMs, bytes: stat.size };
    }));
    return entries.sort((a,b) => b.date - a.date).slice(0, 50);
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}


const projects = new Map();
const projectMemory = createProjectMemory(() => app.getPath('userData'));
const editorWindows = new Set();
const windowProjects = new WeakMap();
let settingsWindow = null;
let globalSettingsWrite = Promise.resolve();

function senderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender) ?? undefined;
}

function broadcast(channel) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) window.webContents.send(channel);
  }
}

const globalSettingsPath = () => path.join(app.getPath('userData'), 'preferences.mira');
const hasGlobalSettings = () => [globalSettingsPath(), ...legacyGlobalSettingsPaths()].some(existsSync);

function legacyGlobalSettingsPaths() {
  return ['settings.swaystyle','settings.mira'].map(name=>path.join(app.getPath('userData'),name));
}

async function readSettingsFile(...files) {
  for (const [index,entry] of files.entries()) {
    try {
      const file = typeof entry === 'function' ? await entry() : entry;
      return await fs.readFile(file,'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT' || index === files.length - 1) throw error;
    }
  }
}

async function readGlobalSettings() {
  try {
    return parseMira(await readSettingsFile(globalSettingsPath(), ...legacyGlobalSettingsPaths()));
  } catch (error) {
    if (error.code === 'ENOENT') return defaultsFor('light');
    throw error;
  }
}

async function writeMiraSettings(file, raw) {
  const settings = normalizeMira(raw);
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, serializeMira(settings), { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return settings;
}

function getRoot(id) {
  const root = projects.get(id);
  if (!root) throw new Error(menuText("ui.b0653477b9fb"));
  return root;
}

function safePath(id, relative = '') {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.includes('\0')) {
    throw new Error(menuText("ui.9a843f900b71"));
  }
  const root = getRoot(id);
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(menuText("ui.b0a34936070b"));
  }
  return resolved;
}

async function verifyRealPath(id, relative = '', allowMissing = false) {
  const rootReal = await fs.realpath(getRoot(id));
  const target = safePath(id, relative);
  let probe = target;
  while (true) {
    try {
      probe = await fs.realpath(probe);
      break;
    } catch (error) {
      if (error.code !== 'ENOENT' || !allowMissing) throw error;
      const parent = path.dirname(probe);
      if (parent === probe) throw error;
      probe = parent;
    }
  }
  if (probe !== rootReal && !probe.startsWith(rootReal + path.sep)) {
    throw new Error(menuText("ui.41adefce7d79"));
  }
  return target;
}

function checkName(name) {
  if (typeof name !== 'string') throw new Error(menuText("ui.a204ca60c772"));
  const clean = name.trim();
  if (!clean || clean === '.' || clean === '..' || /[\\/\0]/.test(clean)) {
    throw new Error(menuText("ui.d02e9947e8a9"));
  }
  return clean;
}

async function listTree(id, relative = '') {
  const target = await verifyRealPath(id, relative);
  if (!(await fs.stat(target)).isDirectory()) throw new Error(menuText("ui.b6d529440b4d"));
  const entries = await fs.readdir(target, { withFileTypes: true });
  return entries
    .filter(entry => !entry.isSymbolicLink())
    .map(entry => ({
      name: entry.name,
      path: path.relative(getRoot(id), path.join(target, entry.name)),
      type: entry.isDirectory() ? 'folder' : 'file',
    }))
    .sort((a, b) => a.type === b.type
      ? a.name.localeCompare(b.name)
      : a.type === 'folder' ? -1 : 1);
}

async function terminalDirectory(id, relative = '') {
  const target = await verifyRealPath(id, relative);
  if (!(await fs.stat(target)).isDirectory()) throw new Error(menuText("ui.f341493992d5"));
  return target;
}
function terminalDescendants(pid) {
  const result = spawnSync('/bin/ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8', timeout: 1000 });
  if (result.status !== 0) return [];
  const children = new Map();
  for (const line of result.stdout.trim().split('\n')) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (!child || child === parent) continue;
    const siblings = children.get(parent) || [];
    siblings.push(child);
    children.set(parent, siblings);
  }
  const descendants = [];
  const pending = [...(children.get(pid) || [])];
  while (pending.length) {
    const child = pending.pop();
    descendants.push(child);
    pending.push(...(children.get(child) || []));
  }
  return descendants.reverse();
}

function closeTerminal(sessionId) {
  const session = terminalSessions.get(sessionId);
  if (!session) return false;
  terminalSessions.delete(sessionId);
  try {
    if (process.platform !== 'win32') {
      for (const pid of terminalDescendants(session.process.pid)) {
        try { process.kill(pid, 'SIGKILL'); } catch { /* Already exited. */ }
      }
      session.process.kill('SIGKILL');
    } else {
      session.process.kill();
    }
  } catch (error) { logDiagnostic('[MiraCode] Terminal close:', error); }
  return true;
}
const githubEnv = () => {
  const env = { ...process.env };
  // Finder launches do not inherit Homebrew's shell PATH.
  if (process.platform === 'darwin') env.PATH = `${env.PATH || '/usr/bin:/bin'}:/opt/homebrew/bin:/usr/local/bin`;
  delete env.GH_DEBUG;
  return env;
};

async function githubAccount() {
  try {
    await gitExec('gh', ['auth', 'status', '--hostname', 'github.com', '--active'], {
      env: githubEnv(), timeout: 5000, windowsHide: true,
    });
  } catch (error) {
    return { status: error.code === 'ENOENT' ? 'missing' : 'signed-out' };
  }
  try {
    const { stdout } = await gitExec('gh', ['api', '--hostname', 'github.com', 'user', '--jq', '.login'], {
      env: githubEnv(), timeout: 6000, windowsHide: true,
    });
    return { status: 'connected', login: stdout.trim() };
  } catch {
    return { status: 'unavailable' };
  }
}

async function githubGitOptions(remote) {
  let url;
  try { url = new URL(remote.trim()); } catch { return []; }
  if (url.origin !== 'https://github.com' || url.username || url.password) return [];
  try {
    await gitExec('gh', ['auth', 'status', '--hostname', 'github.com', '--active'], {
      env: githubEnv(), timeout: 5000, windowsHide: true,
    });
  } catch {
    return [];
  }
  return ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=!gh auth git-credential'];
}

// Git runs only with a fixed executable and argument arrays (never a shell).
async function runGit(projectId, args, options = {}) {
  const cwd = await terminalDirectory(projectId);
  try {
    const result = await gitExec('git', args, {
      cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
      timeout: 20000, windowsHide: true, ...options,
      env: { ...githubEnv(), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    });
    return result.stdout;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(menuText("ui.ff4b83f57af5"));
    throw new Error((error.stderr || error.message || 'Git操作に失敗しました').trim());
  }
}
function validateGitPaths(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 100) throw new Error(menuText("ui.ab4e3f88014c"));
  for (const file of paths) {
    if (typeof file !== 'string' || !file || path.isAbsolute(file) || file.includes('\0') || file.split(/[\\/]/).includes('..')) {
      throw new Error(menuText("ui.7cc799eb8822"));
    }
  }
  return paths;
}
async function assertGitRepo(id) {
  const inside = (await runGit(id, ['rev-parse', '--is-inside-work-tree'])).trim();
  if (inside !== 'true') {
    const error = new Error(menuText("ui.d04647bc21ee"));
    error.code = 'MIRA_NOT_GIT_REPO';
    throw error;
  }
  const top = (await runGit(id, ['rev-parse', '--show-toplevel'])).trim();
  const root = await fs.realpath(getRoot(id));
  if (await fs.realpath(top) !== root) throw new Error(menuText("ui.df5d19cf55f4"));
}
let activeLocale = { id: '', locale: 'ja', messages: {} };
let savedLocaleId = '';
let localeWrite = Promise.resolve();
const localePath = () => path.join(app.getPath('userData'), 'locale.json');

async function refreshLocale() {
  const packs = await listInstalledExtensions();
  const pack = packs.find(item => item.enabled && item.runtime === 'language-pack-v1' && item.id === savedLocaleId);
  activeLocale = pack ? { id: pack.id, locale: pack.locale, messages: pack.messages } : { id: '', locale: 'ja', messages: {} };
  installApplicationMenu();
  broadcast('locale:changed');
}
const menuText = (key, values) => (activeLocale.messages[key] ?? defaultMessages[key] ?? key)
  .replace(/\{(\d+)\}/g, (token, index) => values?.[index] ?? token);

const integrationPath = () => path.join(app.getPath('userData'), 'local-integration.enc');
async function loadIntegration() {
  const encrypted = await fs.readFile(integrationPath()).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!encrypted) return null;
  const decoded = await safeStorage.decryptStringAsync(encrypted);
  const saved = JSON.parse(decoded.result);
  if (!Number.isInteger(saved.port) || saved.port < 1024 || saved.port > 65535 ||
      typeof saved.token !== 'string' || !/^[a-f0-9]{64}$/.test(saved.token)) throw Error('外部連携の設定が不正です。');
  return saved;
}
async function saveIntegration(value) {
  const file = integrationPath();
  if (!value) { await fs.rm(file, {force:true}); return; }
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw Error('外部連携の設定を暗号化できません。');
  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(value));
  const temporary = file + '.' + randomUUID();
  await fs.mkdir(path.dirname(file), {recursive:true});
  try {
    await fs.writeFile(temporary, encrypted, {mode:0o600,flag:'wx'});
    await fs.rename(temporary,file);
  } finally {
    await fs.rm(temporary,{force:true});
  }
}
const localIntegration = createLocalIntegration({ load:loadIntegration,save:saveIntegration,version:() => app.getVersion(), dispatch:async (action, file, stillAuthorized) => {
  const focused = BrowserWindow.getFocusedWindow();
  const window = editorWindows.has(focused) ? focused : editorWindows.size === 1 ? editorWindows.values().next().value : null;
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return false;
  const project = windowProjects.get(window);
  if (action === 'openFile') {
    if (!project) return false;
    try {
      if (!(await fs.stat(await verifyRealPath(project,file))).isFile()) return false;
    } catch { return false; }
  }
  if (!stillAuthorized() || window.isDestroyed() || window.webContents.isDestroyed() || windowProjects.get(window) !== project) return false;
  window.webContents.send('integration:action', {action,project,file});
  return true;
}});

function registerIpc() {
  for (const key of ['status','change']) ipcMain.handle('integration:' + key, (event, enabled, rotate) => {
    if (!settingsWindow || senderWindow(event) !== settingsWindow) throw Error('アプリ設定から操作してください。');
    if (key === 'status') return localIntegration.status();
    if (typeof enabled !== 'boolean') throw Error('Invalid setting');
    return localIntegration.change(enabled, rotate === true);
  });
  ipcMain.handle('locale:read', () => activeLocale);
  ipcMain.handle('locale:select', (event, id) => {
    if (senderWindow(event) !== settingsWindow && !editorWindows.has(senderWindow(event))) throw Error(menuText("ui.58e43b72093b"));
    if (typeof id !== 'string' || id.length > 82) throw Error(menuText("ui.33544273cc87"));
    const task = localeWrite.then(async () => {
      if (id && !(await listInstalledExtensions()).some(item => item.id === id && item.enabled && item.runtime === 'language-pack-v1')) {
        throw Error(menuText("ui.ca6a599a2ea7"));
      }
      await fs.mkdir(app.getPath('userData'), { recursive: true });
      const file = localePath();
      const temp = file + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(temp, JSON.stringify(id), { flag: 'wx', mode: 0o600 });
        await fs.rename(temp, file);
      } finally { await fs.rm(temp, { force: true }); }
      savedLocaleId = id;
      await refreshLocale();
    });
    localeWrite = task.catch(() => {});
    return task;
  });
  ipcMain.handle('mira:startup-error', (_event, message) => {
    if (typeof message === 'string') logStartupError('Renderer startup: ' + message.slice(0,2000));
  });
  ipcMain.handle('git:status', async (_event, id) => {
    try {
      await assertGitRepo(id);
    } catch (error) {
      if (error.code === 'MIRA_NOT_GIT_REPO' || /not a git repository/i.test(error.message)) return { initialized: false, branch: '', files: [] };
      throw error;
    }
    const branch = (await runGit(id, ['branch', '--show-current'])).trim() || '(detached HEAD)';
    const output = await runGit(id, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
    const chunks = output.split('\0');
    const files = [];
    for (let i = 0; i < chunks.length; i++) {
      const entry = chunks[i];
      if (!entry || entry.length < 4) continue;
      const xy = entry.slice(0, 2);
      const file = entry.slice(3);
      if (xy.includes('R') || xy.includes('C')) i++; // consume original path
      files.push({ path: file, index: xy[0], worktree: xy[1], untracked: xy === '??' });
    }
    return { initialized: true, branch, files };
  });
  const gitOperations = createGitOperations({ runGit, assertGitRepo, githubGitOptions });
  ipcMain.handle('git:operations', (_event, id) => gitOperations.state(id));
  ipcMain.handle('git:operate', (_event, id, operation, value) => gitOperations.perform(id, operation, value));
  ipcMain.handle('git:init', async (_event, id) => {
    await runGit(id, ['init']); return true;
  });
  ipcMain.handle('git:stage', async (_event, id, paths) => {
    await assertGitRepo(id);
    const selected = validateGitPaths(paths);
    for (const file of selected) await verifyRealPath(id, file, true);
    await runGit(id, ['add', '--', ...selected]); return true;
  });
  ipcMain.handle('git:unstage', async (_event, id, paths) => {
    await assertGitRepo(id);
    const selected = validateGitPaths(paths);
    const hasHead = await runGit(id, ['rev-parse', '--verify', 'HEAD']).then(() => true, () => false);
    await runGit(id, hasHead ? ['reset', '-q', 'HEAD', '--', ...selected] : ['rm', '--cached', '-r', '--', ...selected]);
    return true;
  });
  ipcMain.handle('git:commit', async (_event, id, message) => {
    await assertGitRepo(id);
    if (typeof message !== 'string' || !message.trim() || message.length > 1000) throw new Error(menuText("ui.a7001062295a"));
    return (await runGit(id, ['commit', '-m', message.trim()])).trim();
  });
  async function worktreeList(id) {
    await assertGitRepo(id);
    return parseWorktrees(await runGit(id, ['worktree', 'list', '--porcelain', '-z']));
  }
  async function lineDiff(id, file) {
    await assertGitRepo(id);
    validateGitPaths([file]);
    await verifyRealPath(id, file);
    return runGit(id, ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv',
      '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', '-U3', '--', file]);
  }
  ipcMain.handle('git:line-diff', async (_event, id, file) => {
    const diff = await lineDiff(id, file);
    return { diff, fingerprint: diffFingerprint(diff) };
  });
  ipcMain.handle('git:stage-lines', async (_event, id, file, fingerprint, selection) => {
    const diff = await lineDiff(id, file);
    if (diffFingerprint(diff) !== fingerprint) throw Error(menuText("ui.f44eea4817bd"));
    const patch = selectedPatch(diff, selection);
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mira-stage-'));
    try {
      const patchFile = path.join(folder, 'selected.patch');
      await fs.writeFile(patchFile, patch, { mode: 0o600 });
      await runGit(id, ['apply', '--cached', '--check', '--', patchFile]);
      if (diffFingerprint(await lineDiff(id, file)) !== fingerprint) throw Error(menuText("ui.f976ad3e31f0"));
      await runGit(id, ['apply', '--cached', '--', patchFile]);
    } finally { await fs.rm(folder, { recursive: true, force: true }); }
  });
  ipcMain.handle('git:graph', async (_event, id) => {
    await assertGitRepo(id);
    const raw = await runGit(id, ['log', '--all', '--topo-order', '-n', '100', '-z', '--format=%H%x00%P%x00%D%x00%s']);
    const fields = raw.split('\0');
    const nodes = [];
    for (let i = 0; i + 3 < fields.length; i += 4) {
      const [hash, parents, refs, subject] = fields.slice(i, i + 4);
      nodes.push({ hash, parents: parents.split(' ').filter(Boolean), refs, subject });
    }
    return nodes;
  });
  ipcMain.handle('git:worktrees', (_event, id) => worktreeList(id));
  ipcMain.handle('git:worktree-add', async (event, id, branch) => {
    await assertGitRepo(id);
    if (typeof branch !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,79}$/.test(branch)) throw Error(menuText("ui.49452fcbac71"));
    await runGit(id, ['check-ref-format', 'refs/heads/' + branch]);
    const selected = await dialog.showSaveDialog(senderWindow(event), { title: menuText("ui.0c140964a299"), buttonLabel: menuText("ui.900f8294213e") });
    if (selected.canceled || !selected.filePath) return;
    if (existsSync(selected.filePath)) throw Error(menuText("ui.c95a90551992"));
    await runGit(id, ['worktree', 'add', '-b', branch, '--', selected.filePath, 'HEAD'], { timeout: 60000 });
  });
  ipcMain.handle('git:worktree-open', async (_event, id, directory) => {
    const tree = (await worktreeList(id)).find(item => item.directory === directory);
    if (!tree || tree.prunable || tree.bare) throw Error(menuText("ui.1d5c9b64e32c"));
    const root = await fs.realpath(tree.directory);
    const project = registerProject(root);
    await projectMemory.touch(root).catch(error => logDiagnostic('[MiraCode] Project memory:', error));
    createWindow('editor', null, project);
  });
  ipcMain.handle('git:worktree-remove', async (event, id, directory) => {
    const trees = await worktreeList(id);
    const tree = trees.slice(1).find(item => item.directory === directory && !item.locked && !item.prunable);
    if (!tree || tree.directory === getRoot(id)) throw Error(menuText("ui.f5cf63bae7c9"));
    const inUse = () => [...editorWindows].some(window => projects.get(windowProjects.get(window)) === tree.directory);
    if (inUse()) throw Error(menuText("ui.26871b2246d7"));
    const decision = await dialog.showMessageBox(senderWindow(event), { type: 'warning',
      message: menuText("ui.bf63ece9b501"), detail: tree.directory,
      buttons: [menuText("ui.bca84ea5c65f"), menuText("ui.e9653dc3edcb")], defaultId: 0, cancelId: 0 });
    if (decision.response !== 1) return;
    if (inUse()) throw Error(menuText("ui.26871b2246d7"));
    await runGit(id, ['worktree', 'remove', '--', tree.directory]);
  });
  async function conflictState(id, file) {
    await assertGitRepo(id);
    validateGitPaths([file]);
    const target = await verifyRealPath(id, file);
    const meta = await fs.lstat(target);
    if (!meta.isFile() || meta.size > 512 * 1024) throw Error(menuText("ui.a72b0945f12d"));
    const stages = await runGit(id, ['--literal-pathspecs', 'ls-files', '--unmerged', '-z', '--', file]);
    if (!stages) throw Error(menuText("ui.83eb0b0a1aca"));
    const bytes = await fs.readFile(target);
    const current = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (current.includes('\0')) throw Error(menuText("ui.a23282fc30b9"));
    return { target, current, stages, fingerprint: diffFingerprint(stages + '\0' + current) };
  }
  ipcMain.handle('git:conflict', async (_event, id, file) => {
    const { current, fingerprint, stages } = await conflictState(id, file);
    const relative = file.split(path.sep).join('/');
    const sides = await Promise.all([2, 3].map(async stage => {
      if (!stages.split('\0').some(line => line.split('\t')[0].endsWith(' ' + stage))) return null;
      const value = await runGit(id, ['show', ':' + stage + ':' + relative]);
      return value.includes('\0') || value.length > 512 * 1024 ? null : value;
    }));
    return { current, fingerprint, ours: sides[0], theirs: sides[1] };
  });
  ipcMain.handle('git:resolve', async (_event, id, file, fingerprint, content) => {
    if (typeof content !== 'string' || Buffer.byteLength(content) > 512 * 1024 || content.includes('\0') ||
        /^(?:<{7}|={7}|>{7}|\|{7})(?:[ \t]|$)/m.test(content)) throw Error(menuText("ui.ba5ab277114d"));
    const state = await conflictState(id, file);
    if (state.fingerprint !== fingerprint) throw Error(menuText("ui.292b8d8a38bc"));
    const temp = state.target + '.' + randomUUID() + '.tmp';
    try {
      const meta = await fs.stat(state.target);
      await fs.writeFile(temp, content, { flag: 'wx', mode: meta.mode & 0o777 });
      if ((await conflictState(id, file)).fingerprint !== fingerprint) throw Error(menuText("ui.09dc9379ea5f"));
      await fs.rename(temp, state.target);
      try { await runGit(id, ['--literal-pathspecs', 'add', '--', file]); }
      catch (error) { throw Error('解決内容は保存されましたが、ステージできませんでした: ' + error.message); }
    } finally { await fs.rm(temp, { force: true }); }
  });
  ipcMain.handle('git:file-history', async (_event, id, file) => {
    await assertGitRepo(id);
    validateGitPaths([file]);
    const target = await verifyRealPath(id, file);
    const relative = path.relative(getRoot(id), target).split(path.sep).join('/');
    const head = await runGit(id, ['rev-parse', '--verify', 'HEAD']).catch(() => '');
    if (!head) return [];
    const output = await runGit(id, ['--literal-pathspecs', 'log', '-n', '40', '-z',
      '--format=%H%x00%aI%x00%an%x00%s', '--', relative]);
    const fields = output.split('\0');
    const entries = [];
    for (let index = 0; index + 3 < fields.length; index += 4) {
      const [hash, date, author, subject] = fields.slice(index, index + 4);
      if (/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(hash)) entries.push({ hash, date, author, subject });
    }
    return entries;
  });
  ipcMain.handle('git:file-revision', async (_event, id, file, hash) => {
    await assertGitRepo(id);
    validateGitPaths([file]);
    if (typeof hash !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(hash)) throw Error(menuText("ui.68737abe5550"));
    const target = await verifyRealPath(id, file);
    const relative = path.relative(getRoot(id), target).split(path.sep).join('/');
    return runGit(id, ['show', hash + ':' + relative]);
  });
  ipcMain.handle('git:editor-base', async (_event, id, file) => {
    const target = await verifyRealPath(id, file);
    await assertGitRepo(id);
    const relative = path.relative(getRoot(id), target).split(path.sep).join('/');
    const tracked = await runGit(id, ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', relative]);
    if (!tracked) return '';
    return runGit(id, ['show', ':0:' + relative]);
  });
  ipcMain.handle('git:diff', async (_event, id, file, staged = false) => {
    await assertGitRepo(id);
    validateGitPaths([file]);
    await verifyRealPath(id, file, true);
    return runGit(id, ['diff', '--no-ext-diff', ...(staged ? ['--cached'] : []), '--', file]);
  });

  // GitHub uses the user's installed Git credential helper or `gh auth login`.
  // No access tokens or passwords are accepted or persisted by MiraCode.
  ipcMain.handle('git:remote', async (_event, id) => {
    await assertGitRepo(id);
    return (await runGit(id, ['remote', 'get-url', 'origin']).catch(error => {
      if (/No such remote|not found/i.test(error.message)) return '';
      throw error;
    })).trim();
  });
  ipcMain.handle('git:set-remote', async (_event, id, url) => {
    await assertGitRepo(id);
    if (typeof url !== 'string' || !/^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\.git)?\/?$/.test(url) || url.length > 300) {
      throw new Error(menuText("ui.a3aac9007a46"));
    }
    const exists = await runGit(id, ['remote', 'get-url', 'origin']).then(() => true, () => false);
    await runGit(id, ['remote', exists ? 'set-url' : 'add', 'origin', url]);
    return true;
  });
  ipcMain.handle('github:account', githubAccount);

  ipcMain.handle('github:open-device-page', () => shell.openExternal('https://github.com/login/device'));
  ipcMain.handle('git:push', async (_event, id) => {
    await assertGitRepo(id);
    const branch = (await runGit(id, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim();
    if (!branch) throw new Error(menuText("ui.a78f12c5ba49"));
    const options = await githubGitOptions(await runGit(id, ['remote', 'get-url', '--push', 'origin']));
    return (await runGit(id, [...options, 'push', '--set-upstream', 'origin', branch], { timeout: 120000 })).trim() || 'Pushが完了しました';
  });
  ipcMain.handle('git:pull', async (_event, id) => {
    await assertGitRepo(id);
    const branch = (await runGit(id, ['branch', '--show-current'])).trim();
    const remoteName = branch ? (await runGit(id, ['config', '--get', `branch.${branch}.remote`]).catch(() => '')).trim() : '';
    const remote = await runGit(id, ['remote', 'get-url', '--', remoteName || 'origin']).catch(() => '');
    const options = await githubGitOptions(remote);
    return (await runGit(id, [...options, 'pull', '--ff-only'], { timeout: 120000 })).trim() || '最新の状態です';
  });

  // MiraScript: custom .mira syntax, not JSON and not executable code.
  ipcMain.handle('settings:read', async (_event, id) => {
    const file = await verifyRealPath(id, 'settings.mira', true);
    try {
      const contents = await readSettingsFile(file, () => verifyRealPath(id, 'settings.swaystyle', true), () => verifyRealPath(id, '.mira', true));
      // Migration: read old JSON settings once and convert to MiraScript on next save.
      if (contents.trimStart().startsWith('{')) {
        const old = JSON.parse(contents);
        const next = defaultsFor(old.theme === 'dark' ? 'dark' : 'light');
        if (/^#[0-9a-fA-F]{6}$/.test(old.textColor || '')) next.colors.text = old.textColor;
        if (old.editor?.fontSize) next.editor.fontSize = old.editor.fontSize;
        next.extensions = old.extensions || [];
        next.terminal = old.terminal;
        return normalizeMira(next);
      }
      return parseMira(contents);
    } catch(error) {
      if(error.code === 'ENOENT') return readGlobalSettings();
      throw new Error(menuText("ui.43b51b3cea60", [error.message]));
    }
  });
  ipcMain.handle('settings:write', async (_event, id, raw) => {
    const file = await verifyRealPath(id, 'settings.mira', true);
    const saved = await writeMiraSettings(file, raw);
    broadcast('settings:app-changed');
    return saved;
  });
  ipcMain.handle('settings:app-read', readGlobalSettings);
  const setupPath = () => path.join(app.getPath('userData'), 'setup-complete');
  ipcMain.handle('setup:needed', () => !existsSync(setupPath()) && !hasGlobalSettings());
  ipcMain.handle('setup:complete', (event, theme) => {
    if (!editorWindows.has(senderWindow(event))) throw Error(menuText("ui.e2e26dc8f8bf"));
    if (![null, 'light', 'dark'].includes(theme)) throw Error(menuText("ui.daa4cab828f6"));
    const task = globalSettingsWrite.then(async () => {
      if (existsSync(setupPath()) || hasGlobalSettings()) return;
      await fs.mkdir(app.getPath('userData'), { recursive: true });
      if (theme) await writeMiraSettings(globalSettingsPath(), defaultsFor(theme));
      await fs.writeFile(setupPath(), '1', { mode: 0o600 });
      broadcast('settings:app-changed');
    });
    globalSettingsWrite = task.catch(() => {});
    return task;
  });
  ipcMain.handle('settings:app-write', (event, raw) => {
    if (senderWindow(event) !== settingsWindow) throw new Error(menuText("ui.26c93b9d6c3d"));
    const task = globalSettingsWrite.then(async () => {
      const saved = await writeMiraSettings(globalSettingsPath(), raw);
      broadcast('settings:app-changed');
      return saved;
    });
    globalSettingsWrite = task.catch(() => {});
    return task;
  });
  ipcMain.handle('extensions:view', (_event, id, view, state) => getExtensionView(id,view,state));
  ipcMain.handle('extensions:open-window', async (event,id,viewId,instance) => {
    const owner = senderWindow(event);
    if (!editorWindows.has(owner)) throw Error('エディターから開いてください。');
    if (instance != null && (typeof instance !== 'string' || instance.length > 220)) throw Error('無効なビュー ID');
    const view = await getExtensionView(id,viewId);
    if (!(view.locations || [view.slot]).includes('window')) throw Error(menuText("ui.af91afe93284"));
    if (owner.isDestroyed()) return false;
    const existing = [...extensionWindows].find(entry => entry.owner === owner && entry.instance === instance &&
      entry.id === id && entry.viewId === viewId && (instance || !view.multipleInstances));
    if (existing) { existing.window.focus(); return true; }
    if (extensionWindows.size >= 8) throw Error(menuText("ui.f46c6908d43c"));
    const window = createWindow('extension', {id, viewId, title:view.title, width:view.width, height:view.height});
    const entry = {owner,instance,id,viewId,window};
    extensionWindows.add(entry);
    let ownerClosed = false;
    const close = () => { ownerClosed = true; if (!window.isDestroyed()) window.close(); };
    owner.once('closed', close);
    window.once('closed', () => {
      extensionWindows.delete(entry);
      owner.removeListener('closed', close);
      if (!quitting && !ownerClosed && instance && !owner.isDestroyed() && !owner.webContents.isDestroyed()) {
        owner.webContents.send('extensions:window-closed', instance);
      }
    });
    return true;
  });
  ipcMain.handle('window:panel', (event, panel, projectId) => {
    const titles = { git: 'Git', terminal: 'ターミナル', extensions: '拡張機能' };
    if (!editorWindows.has(senderWindow(event)) || !Object.hasOwn(titles, panel)) return;
    if (projectId && !projects.has(projectId)) throw new Error(menuText("ui.0156168f05ef"));
    createWindow('panel', { panel, projectId, title: `MiraCode · ${titles[panel]}`, width: 620, height: 440 });
  });
  ipcMain.handle('window:active-project', (event, id) => {
    const window = senderWindow(event);
    if (!editorWindows.has(window) || !projects.has(id)) return;
    windowProjects.set(window, id);
    for (const [sessionId, session] of terminalSessions) {
      if (session.sender === event.sender && session.projectId && session.projectId !== id) {
        closeTerminal(sessionId);
      }
    }
  });
  ipcMain.handle('window:detach-editor-tab', async (event, id, tab) => {
    const source = senderWindow(event);
    const root = projects.get(id);
    if (!root || !editorWindows.has(source) || windowProjects.get(source) !== id) return false;
    let query;
    if (tab?.kind === 'file') {
      const target = await verifyRealPath(id, tab.path);
      if (!(await fs.stat(target)).isFile()) return false;
      query = { tabKind: 'file', tabPath: tab.path };
    } else if (tab?.kind === 'view') {
      const extension = (await listInstalledExtensions()).find(item => item.id === tab.extensionId && item.enabled);
      const view = extension?.contributes?.views?.find(item => item.id === tab.viewId);
      if (!view || !(view.locations || [view.slot]).some(place => place === 'editor' || place === 'split')) return false;
      query = { tabKind: 'view', tabExtension: tab.extensionId, tabView: tab.viewId };
    } else if (tab?.kind === 'git') {
      query = { tabKind: 'git' };
    } else return false;
    if (source.isDestroyed() || windowProjects.get(source) !== id) return false;
    const target = createWindow('editor', null, { id, name: path.basename(root), query });
    try {
      await target.webContents.whenReadyForTab;
      return !target.isDestroyed();
    } catch {
      if (!target.isDestroyed()) target.close();
      return false;
    }
  });
  ipcMain.handle('window:new', event => { openEditorFor(senderWindow(event)); });
  ipcMain.handle('window:settings', openSettingsWindow);
  ipcMain.handle('window:close-settings', event => {
    if (settingsWindow && senderWindow(event) === settingsWindow) settingsWindow.close();
  });
  ipcMain.handle('settings:window-opacity', (event, opacity) => {
    const value = Number(opacity);
    if (!Number.isFinite(value) || value < 0.3 || value > 1) throw new Error(menuText("ui.0bf9611704b3"));
    const window = senderWindow(event);
    if (window && window !== settingsWindow) window.setOpacity(value);
    return value;
  });

  // Imported MiraScript themes live in userData, never execute code.
  const themeDir = () => path.join(app.getPath('userData'), 'mira-themes');
  const themeFile = (id, extension = '.mira') => path.join(themeDir(), id + extension);
  const themeName = file => path.basename(file, path.extname(file));
  const readTheme = id => readSettingsFile(themeFile(id), () => themeFile(id, '.swaystyle'));
  const safeThemeId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
  ipcMain.handle('themes:list', async () => {
    await fs.mkdir(themeDir(), { recursive: true });
    const ids = new Set((await fs.readdir(themeDir()))
      .filter(name => /^[a-f0-9]{32}\.(?:swaystyle|mira)$/.test(name)).map(themeName));
    const themes = [];
    for (const id of ids) {
      try {
        const source = await readTheme(id);
        const settings = parseMira(source);
        const label = await fs.readFile(path.join(themeDir(), id + '.label'), 'utf8').catch(() => id);
        themes.push({ id, name: label.slice(0,80), theme: settings.theme, colors: settings.colors });
      } catch { /* Ignore invalid theme; never execute imported content. */ }
    }
    return themes;
  });
  ipcMain.handle('themes:import', async event => {
    const selected = await dialog.showOpenDialog(senderWindow(event), { title: menuText("ui.4a70c4c63dff"), properties: ['openFile'], filters: [{ name: 'MiraCode Theme', extensions: ['swaystyle', 'mira'] }] });
    if (selected.canceled || !selected.filePaths[0]) return null;
    const sourceFile = selected.filePaths[0];
    if ((await fs.stat(sourceFile)).size > 65536) throw new Error(menuText("ui.dd4d228150d5"));
    const source = await fs.readFile(sourceFile, 'utf8');
    return importTheme(source, themeName(sourceFile));
  });
  async function importTheme(source, name) {
    const settings = parseMira(source);
    const id = createHash('sha256').update(source).digest('hex').slice(0,32);
    await fs.mkdir(themeDir(), { recursive: true });
    await fs.writeFile(themeFile(id), serializeMira(settings), { flag: 'w' });
    await fs.writeFile(path.join(themeDir(), id + '.label'), name.slice(0,80), 'utf8');
    return { id, name, settings };
  }
  ipcMain.handle('catalog:list', (_event, url) => readCatalog(url));
  ipcMain.handle('catalog:open-market', () => openMarketSite());
  ipcMain.handle('catalog:copy-market-url', () => clipboard.writeText(marketUrl));
  async function confirmExtension(window, file, source) {
    const options = {
      type: 'question', buttons: [menuText("ui.bca84ea5c65f"), menuText("ui.d95bee28d794")], defaultId: 0, cancelId: 0,
      message: menuText("ui.6387ba32acd6", [file]),
      detail: `${source}\n信頼できる公開元の拡張機能をインストールしてください。`,
    };
    const result = await (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
    return result.response === 1;
  }
  async function installCatalogItem(window, entry) {
    const { file, url } = releaseAsset(entry);
    if (entry.kind === 'extension' && !(await confirmExtension(window, file, url.href))) return null;
    const data = await downloadRelease(entry);
    if (entry.kind === 'theme') return importTheme(data.toString('utf8'), themeName(file));
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mira-catalog-'));
    try {
      const local = path.join(temp, file);
      await fs.writeFile(local, data);
      return await installExtensionFile(local);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  }
  ipcMain.handle('catalog:install', (event, entry) => installCatalogItem(senderWindow(event), entry));

  handleMarketLink = async link => {
    if (link.length > 3000) throw new Error(menuText("ui.e7d73a1f545c"));
    const url = new URL(link);
    if (url.protocol !== 'miracode:' || url.host !== 'install' || !['', '/'].includes(url.pathname) ||
        url.username || url.password || url.hash) throw new Error(menuText("ui.fe09384a32cb"));
    if (!editorWindows.size && !settingsWindow) createWindow();
    const window = BrowserWindow.getFocusedWindow() ?? settingsWindow ?? editorWindows.values().next().value;
    window?.show();
    const file = url.searchParams.get('package');
    let result;
    if (file) {
      const bundledFile = file === 'Kyoto_Twilight.swaystyle' ? 'Kyoto_Twilight.mira' : file;
      if (!marketPackages.has(bundledFile)) throw new Error(menuText("ui.1c853115bdd7"));
      const local = app.isPackaged ? path.join(process.resourcesPath, bundledFile) :
        /\.(?:swaystyle|mira)$/i.test(file) ? path.join(app.getAppPath(), 'examples', 'themes', bundledFile) : path.join(app.getAppPath(), file);
      if (!existsSync(local)) {
        throw new Error(menuText("ui.a3bf191f59ae"));
      }
      if (/\.(?:swaystyle|mira)$/i.test(file)) result = await importTheme(await fs.readFile(local, 'utf8'), themeName(file));
      else if (await confirmExtension(window, file, marketUrl)) result = await installExtensionFile(local);
    } else {
      result = await installCatalogItem(window, { kind: url.searchParams.get('kind'), url: url.searchParams.get('asset') });
    }
    if (result) {
      broadcast('catalog:changed');
      const options = { type: 'info', message: menuText("ui.cbc8c95152eb", [result.name]) };
      await (window && !window.isDestroyed() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
    }
  };
  ipcMain.handle('themes:read', async (_event, id) => {
    if (!safeThemeId(id)) throw new Error(menuText("ui.fa6e530246f9"));
    return parseMira(await readTheme(id));
  });
  ipcMain.handle('themes:remove', async (_event, id) => {
    if (!safeThemeId(id)) throw new Error(menuText("ui.fa6e530246f9"));
    for (const extension of ['.swaystyle', '.mira']) {
      await fs.rm(themeFile(id, extension), { force: true });
    }
    await fs.unlink(path.join(themeDir(), id + '.label')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    return true;
  });

  // Dynamic MiraCode extension platform. Installed code stays outside the signed .app.
  registerExtensionIpc({
    ipcMain, dialog, openExternal: url => shell.openExternal(url),
    getWorkspace: event => {
      const projectId = windowProjects.get(senderWindow(event));
      const root = projectId && projects.get(projectId);
      return root ? {projectId,root} : null;
    },
    getWindow: event => event ? senderWindow(event) : BrowserWindow.getFocusedWindow(),
    onChanged: () => {
      broadcast('extensions:changed');
      // Run outside the extension manager's serialized install/remove transaction.
      void Promise.resolve().then(refreshLocale).catch(error => logDiagnostic('[MiraCode] Locale:', error));
    }, userData: app.getPath('userData'), utilityProcess,
    hostPath: app.isPackaged
      ? path.join(process.resourcesPath, 'extensionHost.cjs')
      : path.join(app.getAppPath(), 'src', 'main', 'extensionHost.cjs'),
  });
  async function openTerminal(event, projectId, columns = 80, rows = 24, github = false, task = null, debugFile = null, adapter = null) {
    const cwd = github ? app.getPath('home') : await terminalDirectory(projectId);
    const shell = process.platform === 'win32'
      ? (process.env.COMSPEC || (task === null ? 'powershell.exe' : 'cmd.exe'))
      : (process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL :
        process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
    const args = task === null
      ? (process.platform === 'win32' ? [] : ['-l'])
      : (process.platform === 'win32' ? ['/d', '/s', '/c', task] : ['-lc', task]);
    const cols = Math.max(20, Math.min(400, Math.floor(Number(columns) || 80)));
    const lineCount = Math.max(5, Math.min(200, Math.floor(Number(rows) || 24)));
    const sender = event.sender;
    const owner = senderWindow(event);
    if (sender.isDestroyed()) throw new Error(menuText("ui.d0508783d0e3"));
    const sessionId = randomUUID();
    // A missing native PTY binary should fail terminal startup, not app startup.
    let spawn;
    try {
      const modulePath = app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar', 'node_modules', 'node-pty', 'lib', 'index.js')
        : 'node-pty';
      try { ({ spawn } = require(modulePath)); }
      catch (error) {
        if (!app.isPackaged) throw error;
        ({ spawn } = require('node-pty'));
      }
    } catch (error) {
      logDiagnostic('[MiraCode] Terminal module load failed:', error);
      throw new Error(menuText("ui.e7db8487857d"));
    }
    let logFile;
    if (!github) {
      const logDir = terminalLogDir(projectId);
      await fs.mkdir(logDir, { recursive: true });
      logFile = path.join(logDir, sessionId + '.log');
      await fs.writeFile(logFile, '', { flag: 'wx' });
    }
    let child;
    try {
      if (sender.isDestroyed() || (!github && editorWindows.has(owner) && windowProjects.get(owner) !== projectId)) {
        throw new Error(menuText("ui.d0508783d0e3"));
      }
      child = spawn(adapter ? adapter.executable : debugFile ? (/\.py$/i.test(debugFile) ? 'python3' : 'node') : github ? 'gh' : shell,
        adapter ? adapter.args : debugFile ? (/\.py$/i.test(debugFile) ? ['-m', 'pdb', debugFile] : ['inspect', debugFile]) : github
        ? ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https']
        : args, {
        name: 'xterm-256color', cols, rows: lineCount, cwd,
        env: { ...(github || debugFile ? githubEnv() : process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
      });
    } catch (error) {
      if (logFile) await fs.rm(logFile, { force: true });
      throw error;
    }
    // Serialize append operations so output chunks are persisted in order.
    const session = { process: child, sender, projectId, logFile, pending: Promise.resolve() };
    terminalSessions.set(sessionId, session);
    child.onData(data => {
      if (logFile) session.pending = session.pending.then(() => fs.appendFile(logFile, data, 'utf8'))
        .catch(error => logDiagnostic('[MiraCode] Terminal archive failed:', error));
      if (!sender.isDestroyed()) sender.send('mira:pty-data', { sessionId, data });
    });
    child.onExit(({ exitCode, signal }) => {
      terminalSessions.delete(sessionId);
      if (!sender.isDestroyed()) sender.send('mira:pty-exit', { sessionId, exitCode, signal });
    });
    return { sessionId };
  }
  registerGuiDebug({ipcMain, verifyRealPath, getRoot, fs, activeProject: event => windowProjects.get(senderWindow(event)),
    authorizeAdapter: async (event, id, target) => {
      const window = senderWindow(event);
      if (!editorWindows.has(window)) throw Error('エディターから開始してください。');
      const allowed = async () => (await listInstalledExtensions()).find(ext => ext.id === id && ext.enabled &&
        ext.runtime === 'debugger-v1' && ext.debugger.protocol && ext.debugger.extensions.includes(path.extname(target).toLowerCase()));
      const extension = await allowed();
      if (!extension) throw Error('GUI デバッガー拡張を有効にしてください。');
      const result = await dialog.showMessageBox(window, {type:'question', message:extension.name + ' を実行しますか？',
        detail:[extension.debugger.executable,...extension.debugger.args.map(arg=>arg === '{file}' ? target : arg)].join(' '),
        buttons:['キャンセル','実行'],defaultId:0,cancelId:0});
      if (result.response !== 1) return null;
      if (JSON.stringify((await allowed())?.debugger) !== JSON.stringify(extension.debugger)) throw Error('デバッガーの設定が変更されました。');
      return extension.debugger;
    }});
  ipcMain.handle('debug:extension', async (event, id, cols, rows, file, extensionId) => {
    const window = senderWindow(event);
    if (!editorWindows.has(window)) throw Error(menuText("ui.5fb1bc0583fb"));
    const target = await verifyRealPath(id, file);
    if (!(await fs.stat(target)).isFile()) throw Error(menuText("ui.d23591ccd056"));
    const lookup = async () => (await listInstalledExtensions()).find(item => item.id === extensionId &&
      item.enabled && item.runtime === 'debugger-v1' && item.debugger.extensions.includes(path.extname(target).toLowerCase()));
    const extension = await lookup();
    if (!extension) throw Error(menuText("ui.5b50830b72c6"));
    const profile = extension.debugger;
    const args = profile.args.map(arg => arg === '{file}' ? target : arg);
    const consent = await dialog.showMessageBox(window, {
      type: 'warning', message: extension.name + ' でデバッグを開始しますか？',
      detail: [profile.executable, ...args].map(value => JSON.stringify(value)).join(' '),
      buttons: [menuText("ui.bca84ea5c65f"), menuText("ui.77721d5dea60")], defaultId: 0, cancelId: 0,
    });
    if (consent.response !== 1) return { sessionId: null };
    const current = await lookup();
    if (JSON.stringify(current?.debugger) !== JSON.stringify(profile) || await verifyRealPath(id, file) !== target) {
      throw Error(menuText("ui.771c6fa74e1e"));
    }
    return openTerminal(event, id, cols, rows, false, null, target, { executable: profile.executable, args });
  });
  ipcMain.handle('debug:node', async (event, id, cols, rows, file) => {
    if (!editorWindows.has(senderWindow(event))) throw Error(menuText("ui.5fb1bc0583fb"));
    const target = await verifyRealPath(id, file);
    if (!/\.(?:js|mjs|cjs|py)$/i.test(target) || !(await fs.stat(target)).isFile()) throw Error(menuText("ui.8afc8a8c39f1"));
    return openTerminal(event, id, cols, rows, false, null, target);
  });
  ipcMain.handle('terminal:open', (event, projectId, cols, rows) => openTerminal(event, projectId, cols, rows));
  ipcMain.handle('terminal:task', (event, projectId, cols, rows, command) => {
    if (typeof command !== 'string' || !command.trim() || command.length > 2000 || command.includes('\0')) {
      throw new Error(menuText("ui.8d12b463abac"));
    }
    return openTerminal(event, projectId, cols, rows, false, command);
  });
  ipcMain.handle('github:login', (event, cols, rows) => openTerminal(event, null, cols, rows, true));
  ipcMain.handle('terminal:archives', (_event, projectId) => archiveList(projectId));
  ipcMain.handle('terminal:archive-read', async (_event, projectId, archiveId) => {
    if (typeof archiveId !== 'string' || !/^[a-f0-9-]{36}$/.test(archiveId)) throw new Error(menuText("ui.b152c18fa76f"));
    const log = path.join(terminalLogDir(projectId), archiveId + '.log');
    const stat = await fs.stat(log);
    // Read the last 2 MiB only, avoiding huge renderer allocations.
    const handle = await fs.open(log, 'r');
    try {
      const size = Math.min(stat.size, 2 * 1024 * 1024);
      const buf = Buffer.alloc(size);
      await handle.read(buf, 0, size, stat.size - size);
      return buf.toString('utf8');
    } finally { await handle.close(); }
  });
  ipcMain.handle('terminal:write', (event, sessionId, data) => {
    const session = terminalSessions.get(sessionId);
    if (!session || session.sender !== event.sender) return false;
    if (typeof data !== 'string' || data.length > 65536) throw new Error(menuText("ui.dbc84ab6d16b"));
    session.process.write(data);
    return true;
  });
  ipcMain.handle('terminal:resize', (event, sessionId, columns, rows) => {
    const session = terminalSessions.get(sessionId);
    if (!session || session.sender !== event.sender) return false;
    const cols = Math.max(20, Math.min(400, Math.floor(Number(columns) || 80)));
    const lineCount = Math.max(5, Math.min(200, Math.floor(Number(rows) || 24)));
    session.process.resize(cols, lineCount);
    return true;
  });
  ipcMain.handle('terminal:close', (event, sessionId) => {
    const session = terminalSessions.get(sessionId);
    if (!session || session.sender !== event.sender) return false;
    return closeTerminal(sessionId);
  });
  ipcMain.handle('mira:ping' , () => ({ ok: true, version: app.getVersion() }));

  function registerProject(root, event) {
    const id = [...projects].find(([, directory]) => directory === root)?.[0] || randomUUID();
    projects.set(id, root);
    const window = event && senderWindow(event);
    if (window) windowProjects.set(window, id);
    return { id, name: path.basename(root), sessionKey: editorSessionKey(root) };
  }

  ipcMain.handle('project:recent', async () => (await projectMemory.list()).map(item => ({
    name: path.basename(item.root), root: item.root,
  })));
  ipcMain.handle('project:forget', async (_event, root) => {
    if (typeof root === 'string') await projectMemory.forget(root);
  });
  ipcMain.handle('project:reopen', async (event, root) => {
    if (!(await projectMemory.list()).some(project => project.root === root)) {
      throw new Error(menuText("ui.62ca9d6ac047"));
    }
    const directory = await fs.realpath(root);
    if (directory !== root || !(await fs.stat(directory)).isDirectory()) {
      throw new Error(menuText("ui.c306ee15a415"));
    }
    const project = registerProject(directory, event);
    await projectMemory.touch(directory);
    return project;
  });
  ipcMain.handle('project:remember-file', async (_event, id, relative) => {
    const file = await verifyRealPath(id, relative);
    if (!(await fs.stat(file)).isFile()) return;
    await projectMemory.remember(getRoot(id), path.relative(getRoot(id), file));
  });
  ipcMain.handle('project:restore-file', async (_event, id, mode) => {
    const root = getRoot(id);
    const entries = (await projectMemory.list()).find(item => item.root === root)?.files;
    if (!Array.isArray(entries) || !['recent', 'frequent'].includes(mode)) return null;
    const candidates = mode === 'frequent' ? [...entries].sort((a, b) => b.count - a.count) : entries;
    for (const file of candidates) {
      if (typeof file?.path !== 'string') continue;
      try {
        if ((await fs.stat(await verifyRealPath(id, file.path))).isFile()) {
          return { path: file.path, name: path.basename(file.path), type: 'file' };
        }
      } catch { /* The file may have been moved or deleted since the last visit. */ }
    }
    return null;
  });

  async function chooseProjectFolder(event) {
    const { canceled, filePaths } = await dialog.showOpenDialog(senderWindow(event), {
      title: menuText("ui.1d25ade4db27"),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths?.[0]) return null;
    const root = await fs.realpath(filePaths[0]);
    const project = registerProject(root, event);
    await projectMemory.touch(root).catch(error => logDiagnostic('[MiraCode] Project memory:', error));
    return project;
  }
  ipcMain.handle('project:open', chooseProjectFolder);
  ipcMain.handle('project:create', chooseProjectFolder);

  ipcMain.handle('project:tree', (_event, id, relative = '') => listTree(id, relative));

  // Bounded, read-only project search. Never follows symlinks or scans dependencies.
  ipcMain.handle('project:search', async (_event, id, query) => {
    if (typeof query !== 'string' || !query.trim() || query.length > 200) return [];
    const root = await verifyRealPath(id, '');
    const excluded = new Set(['node_modules', '.git', '.vite', 'dist', 'build', '.next', 'coverage', '.cache']);
    const results = [];
    const pending = [{ absolute: root, depth: 0 }];
    const needle = query.toLocaleLowerCase();
    let visited = 0;
    while (pending.length && visited < 3000 && results.length < 200) {
      const { absolute, depth } = pending.shift();
      const entries = await fs.readdir(absolute, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (++visited > 3000 || results.length >= 200) break;
        if (entry.isSymbolicLink()) continue;
        const absolutePath = path.join(absolute, entry.name);
        if (entry.isDirectory()) {
          if (depth < 12 && !excluded.has(entry.name)) pending.push({ absolute: absolutePath, depth: depth + 1 });
          continue;
        }
        if (!entry.isFile()) continue;
        const relative = path.relative(root, absolutePath);
        const nameMatch = relative.toLocaleLowerCase().includes(needle);
        const stat = await fs.stat(absolutePath).catch(() => null);
        if (!stat || stat.size > 512 * 1024) {
          if (nameMatch) results.push({ path: relative, name: entry.name, line: 0, excerpt: 'ファイル名に一致' });
          continue;
        }
        const buffer = await fs.readFile(absolutePath).catch(() => null);
        if (!buffer || buffer.includes(0)) {
          if (nameMatch) results.push({ path: relative, name: entry.name, line: 0, excerpt: 'ファイル名に一致' });
          continue;
        }
        const lines = buffer.toString('utf8').split(/\r?\n/);
        let matches = 0;
        for (let i = 0; i < lines.length && matches < 5 && results.length < 200; i++) {
          if (lines[i].toLocaleLowerCase().includes(needle)) {
            results.push({ path: relative, name: entry.name, line: i + 1, excerpt: lines[i].trim().slice(0, 180) });
            matches++;
          }
        }
        if (nameMatch && !matches && results.length < 200) results.push({ path: relative, name: entry.name, line: 0, excerpt: 'ファイル名に一致' });
      }
    }
    return results;
  });

  ipcMain.handle('file:preview', async (_event, id, relative) => {
    const target = await verifyRealPath(id, relative);
    const extension = path.extname(target).toLowerCase();
    if (extension === '.miraext') return previewExtension(target);
    const types = {
      '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
      '.gif':'image/gif', '.webp':'image/webp', '.bmp':'image/bmp',
      '.ico':'image/x-icon', '.avif':'image/avif', '.svg':'image/svg+xml',
      '.pdf':'application/pdf',
    };
    const mime = types[extension];
    if (!mime) throw new Error(menuText("ui.b59241a32083"));
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > 15 * 1024 * 1024) {
      throw new Error(menuText("ui.d54d540b74e2"));
    }
    const data = await fs.readFile(target);
    return { mime, dataUrl: `data:${mime};base64,${data.toString('base64')}` };
  });
  ipcMain.handle('assistant:workspace-action', async (_event,id,operation,expected,previouslySaved) => {
    const {kind, path:relative,content} = operation ?? {};
    if (!['create','edit','trash'].includes(kind) || typeof relative !== 'string' ||
        !relative || relative.length > 512 || /[\\:\x00-\x1f]/.test(relative) ||
        relative.split('/').some(part => !part || part.startsWith('.') || part.toLowerCase() === 'node_modules') ||
        typeof content !== 'string' || content.length > 32000 ||
        /\.miraext$/i.test(relative)) throw Error(menuText("ui.c2ad287f3ec2"));
    const target = await verifyRealPath(id, relative, kind === 'create');
    if (await fs.realpath(path.dirname(target)) !== path.dirname(target)) throw Error(menuText("ui.1efba1a97efe"));
    if (kind === 'create') {
      const temporary = path.join(path.dirname(target), '.mira-agent-' + randomUUID());
      try {
        await fs.writeFile(temporary, content, {encoding:'utf8',flag:'wx',mode:0o644});
        await fs.link(temporary, target);
      } finally { await fs.rm(temporary,{force:true}); }
      return true;
    }
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.size > 128000 || typeof expected !== 'string' || expected.length > 32000) throw Error(menuText("ui.131a04a09108"));
    const disk = await fs.readFile(target);
    const matchesSaved = typeof previouslySaved === 'string' && previouslySaved.length <= 32000 &&
      disk.equals(Buffer.from(previouslySaved,'utf8'));
    if (!disk.equals(Buffer.from(expected,'utf8')) && !matchesSaved) throw Error(menuText("ui.8b755209cfa8"));
    if (kind === 'trash') await shell.trashItem(target);
    else {
      const temporary = path.join(path.dirname(target), '.mira-agent-' + randomUUID());
      try {
        await fs.writeFile(temporary, content, {encoding:'utf8',flag:'wx',mode:stat.mode & 0o777});
        await fs.rename(temporary,target);
      } finally { await fs.rm(temporary,{force:true}); }
    }
    return true;
  });
  ipcMain.handle('file:read', async (_event, id, relative) => {
    return fs.readFile(await verifyRealPath(id, relative), 'utf8');
  });
  const fileSaveQueues = new Map();
  ipcMain.handle('file:save', async (_event, id, relative, content, expected) => {
    if (typeof content !== 'string') throw new Error(menuText("ui.912ef82d5f8a"));
    const target = await verifyRealPath(id, relative);
    if (path.extname(target).toLowerCase() === '.miraext') throw new Error(menuText("ui.1a3421886b9d"));
    if (!(await fs.stat(target)).isFile()) throw new Error(menuText("ui.31e5b0854c42"));
    const key = await fs.realpath(target);
    const pending = fileSaveQueues.get(key) ?? Promise.resolve();
    const save = pending.catch(() => {}).then(async () => {
      if (typeof expected === 'string') {
        const disk = await fs.readFile(key, 'utf8');
        if (disk === content) return true;
        if (disk !== expected) throw new Error(menuText("file.externalConflict"));
      }
      await fs.writeFile(key, content, 'utf8');
      return true;
    });
    fileSaveQueues.set(key, save);
    try {
      return await save;
    } finally {
      if (fileSaveQueues.get(key) === save) fileSaveQueues.delete(key);
    }
  });

  ipcMain.handle('project:import-dropped', async (event,id,relative,sources) => {
    const window = senderWindow(event);
    if (!window || windowProjects.get(window) !== id) throw Error('対象のプロジェクトを開いてください。');
    const directory = await verifyRealPath(id,relative);
    return importDroppedItems(directory,sources);
  });

  ipcMain.handle('file:create', async (_event, id, parent = '', name) => {
    const clean = checkName(name);
    const directory = await verifyRealPath(id, parent);
    if (!(await fs.stat(directory)).isDirectory()) throw new Error(menuText("ui.7c544887aed4"));
    const relative = path.join(parent, clean);
    const target = await verifyRealPath(id, relative, true);
    const handle = await fs.open(target, 'wx');
    await handle.close();
    return { name: clean, path: relative, type: 'file' };
  });

  ipcMain.handle('folder:create', async (_event, id, parent = '', name) => {
    const clean = checkName(name);
    const directory = await verifyRealPath(id, parent);
    if (!(await fs.stat(directory)).isDirectory()) throw new Error(menuText("ui.7c544887aed4"));
    const relative = path.join(parent, clean);
    await fs.mkdir(await verifyRealPath(id, relative, true));
    return { name: clean, path: relative, type: 'folder' };
  });

  // File manager operations: never overwrite existing items.
  async function itemPaths(id, source, destination) {
    if (!source || !destination || source === destination) throw new Error(menuText("ui.0bf0f9f6340e"));
    const from = await verifyRealPath(id, source);
    const to = await verifyRealPath(id, destination, true);
    const root = getRoot(id);
    if (from === root || to === root || to.startsWith(from + path.sep)) throw new Error(menuText("ui.b026029bb0df"));
    if (!(await fs.stat(path.dirname(to))).isDirectory()) throw new Error(menuText("ui.966c3cb9e722"));
    try { await fs.lstat(to); throw new Error(menuText("ui.53482bc2fb7b")); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    return { from, to };
  }
  ipcMain.handle('item:rename', async (_event, id, relative, name) => {
    const clean = checkName(name);
    const destination = path.join(path.dirname(relative), clean);
    if (relative === destination) return { path: relative, name: clean };
    const { from, to } = await itemPaths(id, relative, destination);
    await fs.rename(from, to);
    return { path: destination, name: clean };
  });
  ipcMain.handle('item:copy', async (_event, id, source, destination) => {
    const { from, to } = await itemPaths(id, source, destination);
    await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false, dereference: false });
    return true;
  });
  ipcMain.handle('item:trash', async (_event, id, relative) => {
    if (!relative) throw new Error(menuText("ui.8a60030bbca3"));
    const target = await verifyRealPath(id, relative);
    if (target === getRoot(id)) throw new Error(menuText("ui.8a60030bbca3"));
    await shell.trashItem(target);
    return true;
  });
  // Kept for backward compatibility; navigation shortcuts do NOT invoke this.
  ipcMain.handle('item:move', async (_event, id, source, destination) => {
    if (typeof source !== 'string' || typeof destination !== 'string' ||
        !source || !destination || source === destination) {
      throw new Error(menuText("ui.0bf0f9f6340e"));
    }
    const from = await verifyRealPath(id, source);
    const to = await verifyRealPath(id, destination, true);
    const root = getRoot(id);
    if (from === root || to === root || to.startsWith(from + path.sep)) {
      throw new Error(menuText("ui.b026029bb0df"));
    }
    if (!(await fs.stat(path.dirname(to))).isDirectory()) {
      throw new Error(menuText("ui.966c3cb9e722"));
    }
    try {
      await fs.lstat(to);
      throw new Error(menuText("ui.53482bc2fb7b"));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await fs.rename(from, to);
    return true;
  });
}

const extensionWindows = new Set();
let quitting = false;

function editorSessionKey(root) {
  return createHash('sha256').update(root).digest('hex');
}

function openEditorFor(source) {
  const id = source && windowProjects.get(source);
  const root = id && projects.get(id);
  return createWindow('editor', null, root ? { id, name: path.basename(root), sessionKey: editorSessionKey(root) } : null);
}

function createWindow(mode = 'editor', extension = null, project = null) {
  // Forge 8 emits preload.cjs. Older Forge builds emit preload.js.
  const preloadNames = [
    typeof MAIN_WINDOW_PRELOAD_VITE_NAME !== 'undefined' ? MAIN_WINDOW_PRELOAD_VITE_NAME : null,
    'preload.cjs',
    'preload.js',
  ];
  const preloadName = preloadNames.find(name => name && existsSync(path.join(__dirname, name)));
  const preloadPath = preloadName ? path.join(__dirname, preloadName) : undefined;
  if (!preloadPath) logDiagnostic('[MiraCode] Bundled preload script was not found:', __dirname);

  const settingsOnly = mode === 'settings';
  const window = new BrowserWindow({
    width: extension?.width ?? 500,
    height: extension?.height ?? (settingsOnly ? 620 : 800),
    title: extension?.title ?? (settingsOnly ? 'MiraCode 設定' : 'MiraCode'),
    minWidth: 400,
    minHeight: 300,
    titleBarStyle: settingsOnly || extension ? 'default' : 'hiddenInset',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: preloadPath,
      webviewTag: mode === "editor" || mode === "extension",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (mode === 'editor') {
    editorWindows.add(window);
    if (project) windowProjects.set(window, project.id);
  }
  const contents = window.webContents;
  configureBrowserGuest(contents);
  if (process.platform === 'darwin' && mode === 'editor') {
    window.on('close', event => {
      if (quitting || ![...terminalSessions.values()].some(session => session.sender === contents)) return;
      event.preventDefault();
      window.hide();
    });
  }
  contents.once('destroyed', () => {
    for (const [id, session] of terminalSessions) {
      if (session.sender === contents) closeTerminal(id);
    }
  });
  window.on('closed', () => {
    editorWindows.delete(window);
    if (settingsWindow === window) settingsWindow = null;
  });

  if (mode === 'editor') contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    const key = input.key;
    let action = null;
    if (input.control && input.shift && !input.meta && !input.alt) {
      if (key === 'ArrowUp') action = 'file-prev';
      if (key === 'ArrowDown') action = 'file-next';
    }
    if (input.meta && input.shift && !input.control && !input.alt) {
      if (key === 'ArrowLeft') action = 'folder-parent';
      if (key === 'ArrowRight') action = 'folder-child';
    }
    if (action) {
      event.preventDefault();
      contents.send('mira:navigation-shortcut', action);
    }
  });

  contents.on('did-fail-load', (_event, code, description) => {
    logDiagnostic('[MiraCode] Renderer load failed:', code, description);
  });
  contents.on('preload-error', (_event, preload, error) => {
    logStartupError(`Preload failed: ${preload} · ${error.message}`);
    if (app.isPackaged) dialog.showErrorBox('MiraCode の起動エラー', 'MiraCode を起動できませんでした。アプリを終了して、もう一度開いてください。');
  });

  contents.on('render-process-gone', (_event, details) => {
    const message = `画面の処理が終了しました (${details.reason}, ${details.exitCode})`;
    logStartupError(message);
    if (app.isPackaged && !window.isDestroyed()) dialog.showErrorBox('MiraCode の起動エラー', '画面が閉じました。MiraCode を開き直してください。');
  });

  if (diagnoseStartup && mode === 'editor') {
    logDiagnostic('[MiraCode] Startup probe:', {
      packaged: app.isPackaged, appPath: app.getAppPath(), userData: app.getPath('userData'),
      preload: preloadPath || null,
    });
    contents.on('console-message', (_event, details) => {
      if (details.level === 'error') logDiagnostic('[MiraCode] Renderer error:', details.message, details.sourceId, details.lineNumber);
    });
    contents.once('did-finish-load', async () => {
      const mainLoadMs = Math.round(Date.now() - startupTimeOrigin);
      try {
        await new Promise(resolve => setTimeout(resolve, 1200));
        if (contents.isDestroyed()) return;
        const result = await contents.executeJavaScript(`(() => {
          const root = document.getElementById('root');
          const status = document.getElementById('mira-startup');
          const bounds = root?.getBoundingClientRect();
          return {
            protocol: location.protocol,
            preloadAvailable: typeof window.mira?.ping === 'function',
            reactMounted: Boolean(root?.childElementCount),
            rootSize: bounds ? [bounds.width, bounds.height] : null,
            startupStatus: status && !status.hidden ? status.textContent : null,
          };
        })()`);
        const processes = app.getAppMetrics().map(({type, memory, cpu})=>({
          type, residentKiB: memory?.workingSetSize ?? null,
          cpuPercent: cpu?.percentCPUUsage ?? null,
        }));
        logDiagnostic('[MiraCode] Startup result:', { ...result, mainLoadMs, processes });
      } catch (error) { logDiagnostic('[MiraCode] Startup inspection failed:', error.message); }
    });
  }

  const devServer = !app.isPackaged && typeof MAIN_WINDOW_VITE_DEV_SERVER_URL !== 'undefined'
    ? MAIN_WINDOW_VITE_DEV_SERVER_URL : null;
  const rendererName = typeof MAIN_WINDOW_VITE_NAME !== 'undefined' ? MAIN_WINDOW_VITE_NAME : 'main_window';
  const rendererPath = path.join(__dirname, '..', 'renderer', rendererName, 'index.html');
  const query = mode === 'panel'
    ? { mode, panel: extension.panel, project: extension.projectId || '' }
    : extension ? {mode, extension:extension.id, view:extension.viewId}
    : project ? {mode, project:project.id, projectName:project.name, sessionKey:project.sessionKey || '', ...project.query} : {mode};
  let load;
  if (devServer) {
    const url = new URL(devServer);
    for (const [key,value] of Object.entries(query)) url.searchParams.set(key,value);
    load = window.loadURL(url.href);
  } else {
    load = window.loadFile(rendererPath, { query });
  }
  if (project?.query) contents.whenReadyForTab = load;
  if (app.isPackaged && !preloadPath) {
    dialog.showErrorBox('MiraCode の起動エラー', '必要なファイルを読み込めませんでした。MiraCode を入れ直してください。');
  }
  load.catch(error => {
    logStartupError('Renderer load failed: ' + error.message);
    if (app.isPackaged && !window.isDestroyed()) {
      dialog.showErrorBox('MiraCode の画面を読み込めません', 'アプリを終了して、もう一度開いてください。');
    }
  });
  return window;
}

async function openMarketSite() {
  try {
    await shell.openExternal(marketUrl);
  } catch (error) {
    if (process.platform !== 'darwin') throw error;
    await gitExec('/usr/bin/open', [marketUrl], { timeout: 8000 });
  }
}

function openSettingsWindow() {
  if (!settingsWindow || settingsWindow.isDestroyed()) settingsWindow = createWindow('settings');
  if (settingsWindow.isMinimized()) settingsWindow.restore();
  settingsWindow.show();
}

const primaryInstance = process.platform === 'darwin' || (app.requestSingleInstanceLock?.() ?? true);
if (!primaryInstance) app.quit();
else app.on('second-instance', (_event, args) => {
  for (const link of args) receiveMarketLink(link);
  const window = BrowserWindow.getFocusedWindow() ?? editorWindows.values().next().value;
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

function installApplicationMenu() {
  const mac = process.platform === 'darwin';
  const editorItem = (label, action, accelerator) => ({
    label, accelerator,
    click: (_item, window) => {
      if (editorWindows.has(window) && !window.webContents.isDestroyed()) {
        window.webContents.send('menu:editor-action', action);
      }
    },
  });
  const settings = { label: menuText("ui.c98007f226ed"), accelerator: 'CmdOrCtrl+,', click: openSettingsWindow };
  const fileItems = [
    { label: menuText("ui.266d7ec81e3c"), accelerator: 'CmdOrCtrl+Alt+N', click: (_item, window) => openEditorFor(window) },
    ...(mac ? [
      editorItem(menuText("ui.4b05cad57b3a"), 'openProject', 'CmdOrCtrl+O'),
      editorItem(menuText("ui.315558423a8b"), 'newProject'),
      { type: 'separator' },
      editorItem(menuText("ui.79e3104df1cf"), 'createFile'),
      editorItem(menuText("ui.b1b05592bf76"), 'createFolder'),
      editorItem(menuText("ui.259574e5fab3"), 'quickOpen'),
      editorItem(menuText("ui.a3030bf8f16d"), 'saveFile'),
    ] : [settings]),
    { type: 'separator' },
    { role: 'close' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ label: menuText("ui.27524f9aeffb"), submenu: [
      { role: 'about' }, { type: 'separator' }, settings, { type: 'separator' },
      { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
      { type: 'separator' }, { role: 'quit' },
    ] }] : []),
    { label: menuText("ui.2b39ec3da17e"), submenu: fileItems },
    { role: 'editMenu', label: menuText("ui.11f9049ddab5") },
    ...(mac ? [
      { label: menuText("ui.17efc6654ed2"), submenu: [
        editorItem(menuText("ui.2bca28dbd539"), 'showCommands'),
        editorItem(menuText("ui.c7d2840a50b5"), 'showSearch'),
        { type: 'separator' },
        editorItem(menuText("ui.b4b3dba2233d"), 'toggleTerminal'),
        editorItem(menuText("ui.5723fe3a63b9"), 'toggleConsole'),
        { type: 'separator' }, { role: 'togglefullscreen' },
      ] },
      { label: menuText("ui.61bc332bf3a6"), submenu: [
        editorItem(menuText("ui.b949c922b6ef"), 'toggleGit'),
        editorItem(menuText("ui.68dfb41d30ab"), 'toggleWorkspaceTools'),
      ] },
      { label: menuText("ui.12bebbe2aa07"), submenu: [
        editorItem(menuText("ui.7bdf6560e7c1"), 'toggleExtensions'),
        { label: menuText("ui.8db6e7267587"), click: () => {
          void openMarketSite().catch(error => logDiagnostic('[MiraCode] Marketplace:', error));
        } },
      ] },
    ] : [{ role: 'viewMenu' }]),
    { role: 'windowMenu', label: menuText("ui.81ea43200d34") },
  ]));
}

app.whenReady().then(async () => {
  if (!primaryInstance) return;
  registerIpc();
  void localIntegration.restore().catch(error => logDiagnostic('[MiraCode] Local integration:', error));
  if (process.platform === 'darwin' && app.isPackaged) {
    const icon = path.join(process.resourcesPath, 'miracode.png');
    if (existsSync(icon)) app.dock?.setIcon(icon);
  }
  installApplicationMenu();
  createWindow();
  localeWrite = (async () => {
    try {
      const stored = JSON.parse(await fs.readFile(localePath(), 'utf8'));
      if (typeof stored === 'string') savedLocaleId = stored;
      if (savedLocaleId) await refreshLocale();
    } catch (error) { if (error.code !== 'ENOENT') logDiagnostic('[MiraCode] Locale:', error); }
  })();
  if (app.isPackaged) app.setAsDefaultProtocolClient?.('miracode');
  for (const link of [...pendingMarketLinks.splice(0), ...process.argv]) receiveMarketLink(link);
  app.on('activate', () => {
    if (!editorWindows.size) createWindow();
    else if (![...editorWindows].some(window => window.isVisible())) {
      for (const window of editorWindows) window.show();
    }
  });
}).catch(error => logDiagnostic('[MiraCode] App startup failed:', error));
app.on('before-quit', () => { quitting = true; void localIntegration.shutdown(); stopExtensions(); for (const id of [...terminalSessions.keys()]) closeTerminal(id); });
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
