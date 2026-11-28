// MiraCode Extension Platform v1 - Electron main process
// Packages: zipped .miraext (manifest.json at archive root) or manifest.json next to extension.js.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const ID = /^[a-z][a-z0-9-]{1,39}\.[a-z][a-z0-9-]{1,39}$/;
const COMMAND = /^[a-zA-Z][a-zA-Z0-9_.-]{1,100}$/;
const workers = new Map();
const pending = new Map();
let serial = 0;
let context;
const extensionRoot = () => path.join(context.userData, 'mira-extensions-v1');
const packagePath = id => path.join(extensionRoot(), id);
const statePath = () => path.join(extensionRoot(), 'state.json');
async function stateRead() { try { return JSON.parse(await fs.readFile(statePath(), 'utf8')); } catch { return {}; } }
async function stateWrite(state) { await fs.mkdir(extensionRoot(), {recursive:true}); await fs.writeFile(statePath(), JSON.stringify(state,null,2)); }
function validateManifest(raw) {
  if (!raw || !ID.test(raw.id || '') || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100) throw Error('Invalid MiraCode extension manifest');
  if (typeof raw.main !== 'string' || !/^[\w./-]+\.c?js$/.test(raw.main) || raw.main.startsWith('/') || raw.main.split('/').includes('..')) throw Error('Invalid extension entry point');
  const permissions = raw.permissions || [];
  if (!Array.isArray(permissions) || permissions.some(p => p !== 'window.messages' && p !== 'workspace.read')) throw Error('Unsupported permission requested');
  const commands = raw.contributes?.commands || [];
  if (!Array.isArray(commands) || commands.length > 30 || commands.some(c => !COMMAND.test(c.command || '') || typeof c.title !== 'string' || c.title.length > 100)) throw Error('Invalid extension commands');
  return {id:raw.id,name:raw.name,version:String(raw.version||'0.0.0').slice(0,30),main:raw.main,permissions,activationEvents:raw.activationEvents||[],contributes:{commands}};
}
async function inspectPackage(dir) {
  const manifest = validateManifest(JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8')));
  const entry = path.resolve(dir,manifest.main);
  if (!entry.startsWith(dir + path.sep)) throw Error('Invalid extension entry');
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
  const st=await fs.stat(input);if(st.size>15*1024*1024)throw Error('Archive too large');
  const {stdout}=await exec('unzip',['-Z','-1',input],{maxBuffer:1024*1024});
  const entries=stdout.split(/\r?\n/).filter(Boolean);
  if(!entries.length||entries.length>250)throw Error('Invalid archive');
  for(const name of entries) if(name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || name.includes('\0')) throw Error('Unsafe archive path');
  await exec('unzip',['-q',input,'-d',destination],{timeout:20000});
  await verifyTree(destination);
}
function stopWorker(id) { const child=workers.get(id); if(child){child.kill();workers.delete(id);} for(const [key,task] of pending){if(task.id===id){clearTimeout(task.timeout);task.reject(Error('Extension stopped'));pending.delete(key);}} }
function stopExtensions(){for(const id of [...workers.keys()])stopWorker(id);}
async function startWorker(id,manifest) {
  if(workers.has(id))return workers.get(id);
  const host=path.join(__dirname,'extensionHost.js');
  const child=context.utilityProcess.fork(host,[],{serviceName:`Mira extension: ${id}`,stdio:'pipe'});
  workers.set(id,child);
  child.on('message', msg => {
    if(msg?.type==='response'){const task=pending.get(msg.requestId);if(task){clearTimeout(task.timeout);pending.delete(msg.requestId);msg.error?task.reject(Error(msg.error)):task.resolve(msg.result);}}
    if(msg?.type==='message' && manifest.permissions.includes('window.messages'))context.getWindow()?.webContents.send('extensions:message',{extension:manifest.name,message:String(msg.message).slice(0,1000)});
  });
  child.on('exit',()=>{if(workers.get(id)===child)stopWorker(id);});
  try {await request(id,'activate',{entry:path.join(packagePath(id),manifest.main),permissions:manifest.permissions,commands:manifest.contributes.commands});}
  catch(e){stopWorker(id);throw e;}
  return child;
}
function request(id,type,data){return new Promise((resolve,reject)=>{const child=workers.get(id);if(!child)return reject(Error('Extension host not running'));const requestId=++serial;const timeout=setTimeout(()=>{pending.delete(requestId);reject(Error('Extension timed out'));stopWorker(id);},10000);pending.set(requestId,{id,resolve,reject,timeout});child.postMessage({type,requestId,...data});});}
async function list(){await fs.mkdir(extensionRoot(),{recursive:true});const state=await stateRead();const entries=await fs.readdir(extensionRoot(),{withFileTypes:true});const result=[];for(const e of entries){if(!e.isDirectory()||!ID.test(e.name))continue;try{const m=await inspectPackage(packagePath(e.name));result.push({...m,enabled:state[m.id]!==false});}catch{}}return result;}
function registerExtensionIpc(opts){context=opts;const {ipcMain,dialog}=opts;
  ipcMain.handle('extensions:list',list);
  ipcMain.handle('extensions:install',async()=>{
    const selection=await dialog.showOpenDialog(context.getWindow(),{title:'MiraCode拡張機能をインストール',properties:['openFile'],filters:[{name:'MiraCode extension',extensions:['miraext','json']}]});
    if(selection.canceled)return null;
    const input=selection.filePaths[0];const temp=await fs.mkdtemp(path.join(os.tmpdir(),'mira-extension-'));
    try{
      if(input.endsWith('.miraext'))await unpack(input,temp);
      else if(path.basename(input)==='manifest.json'){
        const folder=path.dirname(input);await verifyTree(folder);
        await fs.cp(folder,temp,{recursive:true,force:true});
      }else throw Error('Select a .miraext package or manifest.json');
      const manifest=await inspectPackage(temp);
      const target=packagePath(manifest.id);await fs.mkdir(extensionRoot(),{recursive:true});
      stopWorker(manifest.id);await fs.rm(target,{recursive:true,force:true});await fs.rename(temp,target);
      const state=await stateRead();state[manifest.id]=true;await stateWrite(state);
      return {...manifest,enabled:true};
    }finally{await fs.rm(temp,{recursive:true,force:true});}
  });
  ipcMain.handle('extensions:remove',async(_e,id)=>{if(!ID.test(id))throw Error('Invalid extension id');stopWorker(id);await fs.rm(packagePath(id),{recursive:true,force:true});const state=await stateRead();delete state[id];await stateWrite(state);return true;});
  ipcMain.handle('extensions:enabled',async(_e,id,enabled)=>{if(!ID.test(id)||typeof enabled!=='boolean')throw Error('Invalid request');if(!enabled)stopWorker(id);const state=await stateRead();state[id]=enabled;await stateWrite(state);return true;});
  ipcMain.handle('extensions:execute',async(_e,id,command)=>{
    if(!ID.test(id)||!COMMAND.test(command))throw Error('Invalid command');
    const extension=(await list()).find(x=>x.id===id&&x.enabled);if(!extension)throw Error('Extension not enabled');
    if(!extension.contributes.commands.some(c=>c.command===command))throw Error('Command not declared');
    await startWorker(id,extension);return request(id,'execute',{command});
  });
}
module.exports={registerExtensionIpc,stopExtensions};
