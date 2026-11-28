import { validateEditorLanguages } from '../shared/editorLanguageManifest.mjs';
import { validateViews, validateCustomEditors } from './miraUi.mjs';
import { fingerprint, validateSignature } from './extensionSignature.mjs';
import { createPublicKey } from 'node:crypto';
import { validateDeclarative } from './declarativeExtension.mjs';
// MiraCode Extension Platform v1 - Electron main process
// Packages: zipped .miraext (manifest.json at archive root) or manifest.json next to extension.js.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);
const ID = /^[a-z][a-z0-9-]{1,39}\.[a-z][a-z0-9-]{1,39}$/;
const LEGACY_ID = /^[a-z0-9][a-z0-9.-]{1,63}$/;
const ACTIONS = new Set(['save', 'quickOpen', 'search', 'commands', 'console', 'terminal', 'git', 'htmlPreview', 'gemini']);
const COMMAND = /^[a-zA-Z][a-zA-Z0-9_.-]{1,100}$/;
const workers = new Map();
const pending = new Map();
let serial = 0;
let context;
let mutation = Promise.resolve();
const extensionRoot = () => path.join(context.userData, 'mira-extensions-v1');
const packagePath = id => path.join(extensionRoot(), id);
const statePath = () => path.join(extensionRoot(), 'state.json');
const legacyRoot = () => path.join(context.userData, 'mira-extensions');
const legacyPath = id => path.join(legacyRoot(), id + '.json');

function serializeTask(operation) {
  const task = mutation.then(operation);
  mutation = task.catch(() => {});
  return task;
}

async function stateRead() {
  let raw;
  try {
    raw = JSON.parse(await fs.readFile(statePath(), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    raw = {};
  }
  const state = new Map();
  for (const [id, enabled] of Object.entries(raw ?? {})) {
    if (LEGACY_ID.test(id) && typeof enabled === 'boolean') state.set(id, enabled);
  }
  return state;
}

async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function readManifest(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > 64 * 1024) throw Error('Invalid extension manifest file');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function validateLegacy(raw) {
  if (!raw || typeof raw.id !== 'string' || !LEGACY_ID.test(raw.id) ||
      typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80 ||
      !Array.isArray(raw.commands) || raw.commands.length > 30) {
    throw Error('Invalid declarative extension manifest');
  }
  const commands = raw.commands.map(command => {
    if (typeof command?.label !== 'string' || command.label.length > 70 || !ACTIONS.has(command.action)) {
      throw Error('Invalid declarative extension command');
    }
    return { label: command.label, action: command.action };
  });
  return { id: raw.id, name: raw.name, version: String(raw.version || '1.0.0').slice(0, 32), commands };
}
function validateLanguagePack(raw) {
  if (typeof raw.id !== 'string' || !ID.test(raw.id) || raw.id === 'state.json' ||
      typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100) throw Error('Invalid language pack');
  const locale = raw.locale;
  const messages = raw.messages;
  if (typeof locale !== 'string' || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(locale) ||
      !messages || typeof messages !== 'object' || Array.isArray(messages) ||
      Object.keys(messages).length > 1800 || Object.entries(messages).some(([key, value]) =>
        !/^[a-z][a-z0-9.]{0,63}$/.test(key) || typeof value !== 'string' || !value.trim() || value.length > 600)) {
    throw Error('Invalid language pack messages');
  }
  return { id: raw.id, name: raw.name, version: String(raw.version || '1.0.0').slice(0, 30),
    runtime: 'language-pack-v1', locale, messages, contributes: { commands: [], views: [] } };
}
function validateDebugger(raw) {
  if (typeof raw.id !== 'string' || !ID.test(raw.id) || raw.id === 'state.json' ||
      typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100) throw Error('Invalid debugger extension');
  const profile = raw.debugger;
  if (!profile || ![undefined,'dap-stdio','ruby-dap'].includes(profile.protocol) ||
      (profile.protocol === 'ruby-dap' && (profile.executable !== 'rdbg' ||
        JSON.stringify(profile.args) !== '["{file}"]')) || !Array.isArray(profile.extensions) || !profile.extensions.length || profile.extensions.length > 20 ||
      profile.extensions.some(ext => typeof ext !== 'string' || !/^\.[a-z0-9]{1,12}$/.test(ext)) ||
      typeof profile.executable !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,59}$/.test(profile.executable) ||
      !Array.isArray(profile.args) || profile.args.length > 16 ||
      profile.args.filter(arg => arg === '{file}').length !== 1 ||
      profile.args.some(arg => typeof arg !== 'string' || arg.length > 200 || /[\x00-\x1f\x7f]/.test(arg))) {
    throw Error('Invalid debugger profile');
  }
  return { id: raw.id, name: raw.name, version: String(raw.version || '1.0.0').slice(0, 30),
    runtime: 'debugger-v1', debugger: profile, contributes: { commands: [], views: [] } };
}

export function listInstalledExtensions() { return serializeTask(list); }

function validateManifest(raw) {
  if (raw?.runtime === 'language-pack-v1') return validateLanguagePack(raw);
  if (raw?.runtime === 'debugger-v1') return validateDebugger(raw);
  if (raw?.runtime === 'editor-language-v1') {
    if (typeof raw.id !== 'string' || !ID.test(raw.id) || raw.id === 'state.json' ||
        typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100 ||
        raw.main !== undefined || raw.permissions !== undefined ||
        Object.keys(raw.contributes ?? {}).some(key => key !== 'languages')) throw Error('Invalid editor language extension');
    const languages = validateEditorLanguages(raw.contributes?.languages);
    if (!languages.length) throw Error('Editor language extension requires a definition');
    return {id:raw.id, name:raw.name, version:String(raw.version || '1.0.0').slice(0,30),
      runtime:raw.runtime, contributes:{commands:[], views:[], languages}};
  }
  if (raw?.runtime === 'web-v1') {
    if (typeof raw.id !== 'string' || !ID.test(raw.id) || raw.id === 'state.json' ||
        typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100 ||
        typeof raw.version !== 'string' || !raw.version.trim() || raw.version.length > 30 ||
        raw.main !== undefined || (raw.permissions !== undefined &&
          (!Array.isArray(raw.permissions) || raw.permissions.length))) throw Error('Invalid UI extension manifest');
    if (!raw.contributes || Object.keys(raw.contributes).some(key => key !== 'views')) {
      throw Error('UI-only extensions can only contribute views');
    }
    const views = validateViews(raw);
    if (!views.length) {
      throw Error('HTML view required');
    }
    return {id:raw.id, name:raw.name, version:raw.version, runtime:raw.runtime, permissions:[],
      contributes:{commands:[], views}};
  }
  if (!raw || typeof raw.id !== 'string' || (!ID.test(raw.id) || raw.id === 'state.json') || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100) throw Error('Invalid MiraCode extension manifest');
  if (typeof raw.main !== 'string' || !/^[\w./-]+\.[cm]?js$/.test(raw.main) || raw.main.startsWith('/') || raw.main.split('/').includes('..')) throw Error('Invalid extension entry point');
  if (raw.runtime !== undefined && !['restricted-v1','node-v1'].includes(raw.runtime)) throw Error('Unsupported extension runtime');
  const permissions = raw.permissions ?? [];
  if (raw.runtime !== 'node-v1' && raw.main.endsWith('.mjs')) throw Error('ESM requires node-v1');
  if (raw.runtime === 'restricted-v1' && permissions.length) throw Error('Restricted extensions do not request OS capabilities');
  if (!Array.isArray(permissions) || permissions.some(p => p !== 'window.messages' && p !== 'workspace.read' && !(['network.loopback','dialogs.files','host.trusted'].includes(p) && raw.runtime === 'node-v1'))) throw Error('Unsupported permission requested');
  if (permissions.includes('host.trusted') && permissions.includes('network.loopback')) {
    throw Error('host.trusted and network.loopback cannot be combined');
  }
  const commands = raw.contributes?.commands || [];
  if (!Array.isArray(commands) || commands.length > 30 || commands.some(c => typeof c?.command !== 'string' || !COMMAND.test(c.command) || typeof c.title !== 'string' || c.title.length > 100 || (c.presentation !== undefined && !['assistant', 'agent', 'panel', 'preview', 'webview'].includes(c.presentation)))) throw Error('Invalid extension commands');
  if (commands.some(command => command.slot !== undefined &&
      (command.presentation !== 'preview' || !['panel', 'editor'].includes(command.slot)))) {
    throw Error('Invalid preview slot');
  }
  const fileMenu = raw.contributes?.fileMenu || [];
  if (!Array.isArray(fileMenu) || fileMenu.length > 30 ||
      fileMenu.some(id => !commands.some(command => command.command === id && !command.presentation))) {
    throw Error('Invalid file menu contributions');
  }
  if (new Set(commands.map(command => command.command)).size !== commands.length) throw Error('Duplicate extension commands');
  const views = validateViews(raw);
  const services = raw.contributes?.services ?? [];
  if (!Array.isArray(services) || services.length > 16 ||
      services.some(service=>typeof service?.id !== 'string' || !/^[a-z][\w.-]{1,63}$/.test(service.id) ||
        !commands.some(command=>command.command === service.command && !command.presentation)) ||
      new Set(services.map(service=>service.id)).size !== services.length) throw Error('Invalid extension services');
  if (views.some(view=>view.commands.some(id=>!commands.some(command=>command.command===id)))) throw Error('Undeclared view command');
  return {id:raw.id,name:raw.name,version:String(raw.version||'0.0.0').slice(0,30),main:raw.main,runtime:raw.runtime,permissions,activationEvents:raw.activationEvents||[],contributes:{commands,fileMenu,views,languages:validateEditorLanguages(raw.contributes?.languages),services:services.map(({id,command})=>({id,command})),customEditors:validateCustomEditors(raw, views)}};
}
const signerPath = id => path.join(extensionRoot(), id + '.signer.json');
async function pinnedSigner(id) {
  try { return JSON.parse(await fs.readFile(signerPath(id),'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
const trustedKeys = () => path.join(context.userData, 'mira-trusted-publishers');

async function inspectPackage(dir) {
  const raw = await readManifest(path.join(dir, 'manifest.json'));
  const signer = await validateSignature(dir, trustedKeys());
  const manifest = raw.runtime === 'declarative-v1' ? validateDeclarative(raw) : validateManifest(raw);
  if (signer) manifest.signer = signer;
  if (!manifest.main) return manifest;
  const entry = path.resolve(dir,manifest.main);
  if (!entry.startsWith(dir + path.sep)) throw Error('Invalid extension entry');
  if (!(await fs.realpath(entry)).startsWith(await fs.realpath(dir) + path.sep)) throw Error('Invalid extension entry');
  const st = await fs.lstat(entry);
  if (!st.isFile() || st.isSymbolicLink() || st.size > 2*1024*1024) throw Error('Invalid extension script');
  return manifest;
}
async function verifyTree(dir) {
  let count=0,total=0;
  async function walk(p) {
    for (const entry of await fs.readdir(p,{withFileTypes:true})) {
      const full=path.join(p,entry.name); const stat=await fs.lstat(full);
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) throw Error('Links and special files are not allowed');
      if (++count > 250) throw Error('Too many extension files');
      if (stat.isFile()) {total+=stat.size; if(total>15*1024*1024)throw Error('Extension too large');}
      if(stat.isDirectory())await walk(full);
    }
  }
  await walk(dir);
}
async function unpack(input,destination) {
  const st = await fs.stat(input);
  if (!st.isFile() || st.size > 15 * 1024 * 1024) throw Error('Invalid extension archive');
  const {stdout}=await exec('unzip',['-Z','-1',input],{maxBuffer:1024*1024});
  const entries=stdout.split(/\r?\n/).filter(Boolean);
  if(!entries.length||entries.length>250||new Set(entries).size!==entries.length)throw Error('Invalid archive');
  for(const name of entries) if(name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || name.includes('\0')) throw Error('Unsafe archive path');
  await exec('unzip',['-qn',input,'-d',destination],{timeout:20000});
  await verifyTree(destination);
}
function stopWorker(id) {
  const worker = workers.get(id);
  workers.delete(id);
  worker?.dispose?.();
  worker?.child.kill();
  for (const [key, task] of pending) {
    if (task.worker !== worker) continue;
    clearTimeout(task.timeout);
    pending.delete(key);
    task.reject(Error('Extension stopped'));
  }
}

function stopPackageWorkers(id) {
  for (const [key, worker] of workers) if (worker.packageId === id) stopWorker(key);
}

function stopExtensions() {
  for (const id of workers.keys()) stopWorker(id);
}

function startWorker(id, manifest, key = id) {
  if (workers.has(key)) return workers.get(key);
  const child = context.utilityProcess.fork(context.hostPath, [], {
    serviceName: `Mira extension: ${id}`,
    stdio: 'ignore',
  });
  const worker = { id:key, packageId:id, child, ready: null };
  workers.set(key, worker);
  child.on('message', msg => {
    if (workers.get(key) !== worker) return;
    if (msg?.type === 'response') {
      const task = pending.get(msg.requestId);
      if (!task || task.worker !== worker) return;
      clearTimeout(task.timeout);
      pending.delete(msg.requestId);
      if (msg.error) task.reject(Error(msg.error));
      else task.resolve(msg.result);
    }
    if (msg?.type === 'host-request' && manifest.permissions.includes('host.trusted')) {
      const task = pending.get(msg.requestId);
      if (!task || task.worker !== worker || !task.window || task.window.isDestroyed()) return;
      if (!Number.isSafeInteger(msg.callId) || msg.callId < 1) return;
      const respond = (result,error) => {
        if (workers.get(key) === worker && pending.get(msg.requestId) === task) {
          worker.child.postMessage({type:'host-response',callId:msg.callId,result,error});
        }
      };
      void (async () => {
        if (msg.method !== 'openExternal' || typeof msg.url !== 'string' || msg.url.length > 4096) {
          throw Error('Unsupported host API request');
        }
        const url = new URL(msg.url);
        if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw Error('HTTP/HTTPS URL required');
        await context.openExternal(url.href);
        return true;
      })().then(result=>respond(result),error=>respond(undefined,error.message)).catch(()=>{});
    }
    if (msg?.type === 'message' && manifest.permissions.includes('window.messages')) {
      const window = pending.get(msg.requestId)?.window ?? context.getWindow();
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send('extensions:message', {
          extension: manifest.name,
          message: String(msg.message).slice(0, 1000),
        });
      }
    }
  });
  const stopCurrentWorker = () => {
    if (workers.get(key) === worker) stopWorker(key);
  };
  child.on('exit', stopCurrentWorker);
  child.on('error', stopCurrentWorker);
  worker.ready = request(worker, 'activate', {
    entry: path.join(packagePath(id), manifest.main),
    restricted: manifest.runtime === 'restricted-v1',
    trusted: manifest.permissions.includes('host.trusted'),
    nodeRuntime: manifest.runtime === 'node-v1',
    localHttp: manifest.permissions.includes('network.loopback'),
    commands: manifest.contributes.commands.map(command => command.command),
  }).catch(error => {
    stopCurrentWorker();
    throw error;
  });
  return worker;
}

function request(worker, type, data, window, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (workers.get(worker.id) !== worker) return reject(Error('Extension host not running'));
    const requestId = ++serial;
    const timeout = setTimeout(() => {
      pending.delete(requestId);
      reject(Error('Extension timed out'));
      stopWorker(worker.id);
    }, timeoutMs);
    pending.set(requestId, { worker, resolve, reject, timeout, window });
    try {
      worker.child.postMessage({ type, requestId, ...data });
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(requestId);
      reject(error);
    }
  });
}

async function list() {
  const state = await stateRead();
  const result = new Map();
  await fs.mkdir(extensionRoot(), { recursive: true });
  for (const entry of await fs.readdir(extensionRoot(), { withFileTypes: true })) {
    if (!entry.isDirectory() || !ID.test(entry.name)) continue;
    try {
      const manifest = await inspectPackage(packagePath(entry.name));
      const pinned = await pinnedSigner(entry.name);
      if (manifest.id === entry.name && (!pinned || manifest.signer === pinned)) result.set(manifest.id, manifest);
    } catch { /* Ignore incomplete packages. */ }
  }
  await fs.mkdir(legacyRoot(), { recursive: true });
  for (const name of await fs.readdir(legacyRoot())) {
    const id = name.slice(0, -5);
    if (!name.endsWith('.json') || !LEGACY_ID.test(id) || result.has(id)) continue;
    try {
      if (await pinnedSigner(id)) continue;
      const raw = await readManifest(legacyPath(id));
      const manifest = raw.runtime === 'declarative-v1' ? validateDeclarative(raw) : validateLegacy(raw);
      if (manifest.id === id) result.set(id, manifest);
    } catch { /* Ignore invalid legacy manifests. */ }
  }
  return [...result.values()].map(manifest => ({
    ...manifest, enabled: state.get(manifest.id) !== false,
  }));
}

async function install(input) {
  const archive = path.extname(input).toLowerCase() === '.miraext';
  const sourceManifest = path.basename(input) === 'manifest.json';
  if (!archive && !sourceManifest) throw Error('Select a .miraext package or manifest.json');

  let raw;
  if (archive) {
    const file = await fs.open(input, 'r');
    const signature = Buffer.alloc(4);
    try { await file.read(signature, 0, signature.length, 0); }
    finally { await file.close(); }
    if (!signature.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) raw = await readManifest(input);
  } else {
    raw = await readManifest(input);
  }

  const signedFolder = sourceManifest && await fs.access(path.join(path.dirname(input),'signature.json')).then(() => true, () => false);
  if (!signedFolder && raw !== undefined && !['language-pack-v1', 'debugger-v1', 'web-v1', 'editor-language-v1'].includes(raw?.runtime) && typeof raw?.main !== 'string') {
    const manifest = raw?.runtime === 'declarative-v1' ? validateDeclarative(raw) : validateLegacy(raw);
    if (await pinnedSigner(manifest.id)) throw Error('更新には同じ署名者の署名が必要です');
    if ((await list()).some(item => item.id === manifest.id && item.main)) {
      throw Error('Remove the JavaScript extension with the same ID first');
    }
    await writeJson(legacyPath(manifest.id), manifest);
    const state = await stateRead();
    return { ...manifest, enabled: state.get(manifest.id) !== false };
  }

  await fs.mkdir(extensionRoot(), { recursive: true });
  const temp = await fs.mkdtemp(path.join(extensionRoot(), '.install-'));
  try {
    const staging = path.join(temp, 'package');
    if (archive) {
      if (raw !== undefined) throw Error('Extensions with bundled files require a ZIP package');
      await fs.mkdir(staging);
      await unpack(input, staging);
    } else {
      const folder = path.dirname(input);
      if (raw.runtime === 'declarative-v1') validateDeclarative(raw); else validateManifest(raw);
      await verifyTree(folder);
      await fs.cp(folder, staging, { recursive: true });
      await verifyTree(staging);
    }
    const manifest = await inspectPackage(staging);
    for (const view of manifest.contributes.views || []) await loadView(staging, view);
    const pinned = await pinnedSigner(manifest.id);
    if (pinned && pinned !== manifest.signer) throw Error('更新には同じ署名者の署名が必要です');
    const state = await stateRead();
    const target = packagePath(manifest.id);
    const backup = path.join(temp, 'previous');
    stopPackageWorkers(manifest.id);
    const updating = await fs.rename(target, backup).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    try {
      await fs.rename(staging, target);
      if (manifest.signer) await writeJson(signerPath(manifest.id), manifest.signer);
    } catch (error) {
      if (!(await fs.lstat(staging).then(() => true, () => false))) await fs.rm(target,{recursive:true,force:true});
      if (updating) await fs.rename(backup, target);
      throw error;
    }
    return { ...manifest, enabled: state.get(manifest.id) !== false };
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

async function installExtensionFile(input) {
  const result = await serializeTask(() => install(input));
  context.onChanged?.();
  return result;
}

async function loadView(directory, view) {
  if (!/^(?:[a-zA-Z0-9_-][\w.-]*\/)*[a-zA-Z0-9_-][\w.-]*\.html$/i.test(view.file)) {
    throw Error('Invalid HTML view path');
  }
  const root = await fs.realpath(directory);
  const file = await fs.realpath(path.resolve(root,view.file));
  if (!file.startsWith(root + path.sep)) throw Error('HTML view is outside the extension');
  const info = await fs.stat(file);
  if (!info.isFile() || info.size > 2 * 1024 * 1024) throw Error('HTML view exceeds 2 MB');
  return { webDocument:await fs.readFile(file,'utf8') };
}

function getExtensionView(id, viewId, state) {
  return serializeTask(async () => {
    if (typeof id !== 'string' || !ID.test(id) || typeof viewId !== 'string') throw Error('ビュー ID が不正です');
    const extension = (await list()).find(item => item.id === id && item.enabled);
    const view = extension?.contributes?.views?.find(item => item.id === viewId);
    if (!view) throw Error('拡張ビューが見つかりません');
    return { ...view, ...await loadView(packagePath(id), view),
      browser: id === 'mira.web-browser' && view.id === 'browser.main' && extension.runtime === 'web-v1' };
  });
}

function registerExtensionIpc(opts) {
  context = opts;
  const { ipcMain, dialog } = opts;
  ipcMain.handle('extensions:trust-key', async event => {
    const selected = await dialog.showOpenDialog(context.getWindow(event), {
      title:'署名者の公開鍵（PEM）を登録', properties:['openFile'], filters:[{name:'公開鍵',extensions:['pem']}],
    });
    if (selected.canceled || !selected.filePaths[0]) return null;
    const file = selected.filePaths[0];
    if ((await fs.stat(file)).size > 8192) throw Error('公開鍵が大きすぎます');
    const pem = await fs.readFile(file, 'utf8');
    if (!/^-----BEGIN PUBLIC KEY-----/.test(pem)) throw Error('Ed25519 の公開鍵 PEM を選んでください');
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw Error('Ed25519 の公開鍵を選んでください');
    const id = fingerprint(key);
    const confirmation = await dialog.showMessageBox(context.getWindow(event), {
      type:'question', buttons:['キャンセル','登録'], cancelId:0, defaultId:0,
      message:'署名者の公開鍵を登録しますか？', detail:'SHA-256: ' + id,
    });
    if (confirmation.response !== 1) return null;
    await fs.mkdir(trustedKeys(),{recursive:true});
    await fs.writeFile(path.join(trustedKeys(),id+'.pem'),key.export({type:'spki',format:'pem'}));
    return id;
  });
  ipcMain.handle('extensions:list', () => serializeTask(list));
  ipcMain.handle('extensions:install', async event => {
    const selection = await dialog.showOpenDialog(context.getWindow(event), {
      title: 'MiraCode拡張機能をインストール',
      properties: ['openFile'],
      filters: [{ name: 'MiraCode extension', extensions: ['miraext', 'json'] }],
    });
    const input = selection.filePaths[0];
    if (selection.canceled || !input) return null;
    return installExtensionFile(input);
  });
  ipcMain.handle('extensions:remove', (_event, id) => serializeTask(async () => {
    if (typeof id !== 'string' || !LEGACY_ID.test(id)) throw Error('Invalid extension id');
    const state = await stateRead();
    stopPackageWorkers(id);
    if (ID.test(id) && id !== 'state.json') await fs.rm(packagePath(id), { recursive: true, force: true });
    await fs.rm(legacyPath(id), { force: true });
    await fs.rm(signerPath(id), { force: true });
    state.delete(id);
    await writeJson(statePath(), Object.fromEntries(state));
    context.onChanged?.();
    return true;
  }));
  ipcMain.handle('extensions:enabled', (_event, id, enabled) => serializeTask(async () => {
    if (typeof id !== 'string' || !LEGACY_ID.test(id) || typeof enabled !== 'boolean') throw Error('Invalid request');
    if (!(await list()).some(item => item.id === id)) throw Error('Extension not installed');
    const state = await stateRead();
    state.set(id, enabled);
    await writeJson(statePath(), Object.fromEntries(state));
    if (!enabled) stopPackageWorkers(id);
    context.onChanged?.();
    return true;
  }));
  ipcMain.handle('extensions:pick-media', async (event, id, mode) => {
    if (typeof id !== 'string' || !ID.test(id) || !['open-video','save-video'].includes(mode)) {
      throw Error('Invalid file dialog request');
    }
    const extension = (await listInstalledExtensions()).find(item => item.id === id && item.enabled);
    if (extension?.runtime !== 'node-v1' || !extension.permissions.includes('dialogs.files')) {
      throw Error('This extension cannot open file dialogs');
    }
    const window = context.getWindow(event);
    if (!window || window.isDestroyed()) throw Error('A live editor window is required');
    if (mode === 'open-video') {
      const result = await dialog.showOpenDialog(window, {
        properties:['openFile'],
        filters:[{name:'Video',extensions:['mp4','mov','m4v','webm','mkv','avi']}],
      });
      return result.canceled ? null : result.filePaths[0] || null;
    }
    const result = await dialog.showSaveDialog(window, {
      defaultPath:'Mira Video.mp4',
      filters:[{name:'MP4',extensions:['mp4']}],
    });
    return result.canceled ? null : result.filePath || null;
  });
  const aiTasks = new Map();
  ipcMain.handle('extensions:cancel-ai', (event, token) => {
    const task = aiTasks.get(token);
    if (task?.sender !== event.sender) return false;
    task.cancelled = true;
    stopWorker(task.key);
    return true;
  });
  async function execute(_event, id, command, input, taskOptions, verifyCaller) {
    if (typeof id !== 'string' || !ID.test(id) || typeof command !== 'string' || !COMMAND.test(command)) {
      throw Error('Invalid command');
    }
    const sender = _event?.sender;
    const token = taskOptions?.token;
    if (token !== undefined && (!sender || typeof token !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(token) || aiTasks.has(token) || aiTasks.size >= 8)) throw Error('Invalid AI task');
    const task = typeof token === 'string' ? {sender, key:Symbol(token)} : null;
    const dispose = () => { if (task) { task.cancelled = true; stopWorker(task.key); } };
    if (task) {
      aiTasks.set(token, task);
      sender.once('destroyed', dispose);
    }
    try {
      const { worker, presentation, trusted } = await serializeTask(async () => {
        if (task?.cancelled) throw Error('AI task cancelled');
        const installed = await list();
        verifyCaller?.(installed);
        const extension = installed.find(item => item.id === id && item.enabled);
        if (!extension?.main) throw Error('Executable extension not enabled');
        const declared = extension.contributes?.commands.find(item => item.command === command);
        if (!declared) throw Error('Command not declared');
        if (task && !['assistant','agent'].includes(declared.presentation)) throw Error('Invalid AI command');
        if (task?.cancelled) throw Error('AI task cancelled');
        const trusted = extension.permissions.includes('host.trusted');
        let key = task?.key;
        if (trusted) {
          const window = context.getWindow(_event);
          if (!sender || sender.isDestroyed() || !window || window.isDestroyed()) throw Error('A live window is required');
          key ??= Symbol(id);
          if (!task) {
            const existing = [...workers.values()].find(candidate=>candidate.packageId===id && candidate.trustedSender===sender);
            if (existing) key=existing.id;
          }
          if (!workers.has(key)) {
            const consent = await dialog.showMessageBox(window,{type:'question',
              message:extension.name + ' に拡張ホストへのアクセスを許可しますか？',
              detail:'この拡張はNode.jsでファイル、ネットワーク、外部プロセスを操作でき、MiraCodeの作業フォルダーを取得できます。',
              buttons:['キャンセル','許可'],defaultId:0,cancelId:0});
            if (consent.response!==1 || sender.isDestroyed() || task?.cancelled) throw Error('Trusted host access was not authorized');
            const worker=startWorker(id,extension,key);
            worker.trustedSender=task ? null : sender;
            const stop=()=>stopWorker(key);
            sender.once('destroyed',stop);
            worker.dispose=()=>sender.removeListener('destroyed',stop);
          }
        }
        if (extension.permissions.includes('network.loopback')) {
          if (task || !sender || sender.isDestroyed()) throw Error('A live editor window is required for local HTTP');
          key = id + ':loopback:' + sender.id;
          if (!workers.has(key)) {
            const window = context.getWindow(_event);
            if (!window || window.isDestroyed()) throw Error('A live editor window is required for local HTTP');
            const consent = await dialog.showMessageBox(window, {type:'question',
              message: extension.name + ' のローカル HTTP サーバーを許可しますか？',
              detail:'このウィンドウを閉じると停止します。Node.js 拡張はローカルの実行権限を持ちます。',
              buttons:['キャンセル','許可'],defaultId:0,cancelId:0});
            if (consent.response !== 1 || sender.isDestroyed()) throw Error('Local HTTP was not authorized');
            const worker = startWorker(id, extension, key);
            const stop = () => stopWorker(key);
            sender.once('destroyed', stop);
            worker.dispose = () => sender.removeListener('destroyed', stop);
          }
        }
        return {worker:startWorker(id, extension, key), presentation:declared.presentation,trusted};
      });
      await worker.ready;
      return await request(worker, 'execute', {command,input,workspace:trusted ? context.getWorkspace?.(_event) ?? null : null}, context.getWindow(_event),
        ['assistant','agent'].includes(presentation) ? 75000 : 10000);
    } finally {
      if (task) {
        aiTasks.delete(token);
        sender.removeListener('destroyed', dispose);
        stopWorker(task.key);
      }
    }
  }
  ipcMain.handle('extensions:execute',(event,id,command,input,options)=>execute(event,id,command,input,options));
  ipcMain.handle('extensions:view-call',async (event,id,viewId,kind,target,input)=>{
    if (!event.sender || event.sender.isDestroyed() || !context.getWindow(event) ||
        typeof id !== 'string' || typeof viewId !== 'string' || typeof target !== 'string' || target.length > 150) {
      throw Error('Invalid view call');
    }
    const json=JSON.stringify(input ?? null);
    if (json.length > 65536) throw Error('View call input is too large');
    const viewOf=installed=>installed.find(item=>item.id===id&&item.enabled)
      ?.contributes?.views?.find(view=>view.id===viewId);
    let result;
    if (kind === 'command') {
      result=await execute(event,id,target,JSON.parse(json),undefined,installed=>{
        if (!viewOf(installed)?.commands.includes(target)) throw Error('Command is not declared for this view');
      });
    } else if (kind === 'service') {
      const [provider,name,...extra]=target.split('/');
      if (extra.length || !provider || !name) throw Error('Invalid service name');
      const installed=await listInstalledExtensions();
      const getRoute=items=>items.find(item=>item.id===provider&&item.enabled)
        ?.contributes?.services?.find(service=>service.id===name)?.command;
      if (!viewOf(installed)?.services.includes(target)) throw Error('Service is not declared for this view');
      const command=getRoute(installed);
      if (!command) throw Error('Service is unavailable');
      result=await execute(event,provider,command,JSON.parse(json),undefined,items=>{
        if (!viewOf(items)?.services.includes(target) || getRoute(items)!==command) throw Error('Service is unavailable');
      });
    } else throw Error('Invalid view call');
    const response=JSON.stringify(result ?? null);
    if (response.length > 262144) throw Error('View call result is too large');
    return JSON.parse(response);
  });
}

export { getExtensionView, installExtensionFile, registerExtensionIpc, stopExtensions };
