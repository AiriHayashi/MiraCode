// Utility processes isolate extension crashes. Installed JavaScript has Node access.
const { createServer } = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { AsyncLocalStorage } = require('node:async_hooks');
const requests = new AsyncLocalStorage();
const handlers = new Map();
let restrictedDispatch;
const allowedCommands = new Set();
let localHttpAllowed = false;
let trusted = false;
let nextCall = 0;
const hostCalls = new Map();

function openExternal(url) {
  const request = requests.getStore();
  if (!trusted || !request || request.closed) throw Error('host.trusted is required during a command');
  if (hostCalls.size >= 8) throw Error('Too many pending host requests');
  return new Promise((resolve,reject)=>{
    const callId=++nextCall;
    const timer=setTimeout(()=>{
      hostCalls.delete(callId);
      reject(Error('Host API timed out'));
    },5000);
    hostCalls.set(callId,{resolve,reject,timer});
    try { process.parentPort.postMessage({type:'host-request',requestId:request.id,callId,method:'openExternal',url}); }
    catch(error){clearTimeout(timer);hostCalls.delete(callId);reject(error);}
  });
}
const servers = new Map();
const localHttp = Object.freeze({
  async listen(handler) {
    if (!localHttpAllowed || requests.getStore() == null) throw Error('Local HTTP requires a permitted extension command');
    if (typeof handler !== 'function' || servers.size >= 4) throw Error('Invalid handler or too many local servers');
    const id = randomBytes(16).toString('hex');
    const token = randomBytes(32).toString('hex');
    const expected = Buffer.from('Bearer ' + token);
    const server = createServer({requestTimeout:15000,headersTimeout:8000}, (req,res) => {
      const auth = Buffer.from(req.headers.authorization || '');
      if (req.headers.host !== '127.0.0.1:' + server.address()?.port ||
          req.headers.origin || auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
        res.writeHead(403).end();
        return;
      }
      delete req.headers.authorization;
      Promise.resolve().then(() => handler(req,res)).catch(() => {
        if (!res.headersSent) res.writeHead(500).end();
        else res.destroy();
      });
    });
    server.maxConnections = 32;
    servers.set(id,server);
    try {
      await new Promise((resolve,reject) => {
        server.once('error',reject);
        server.listen(0,'127.0.0.1',resolve);
      });
      return {id,url:'http://127.0.0.1:' + server.address().port, token};
    } catch (error) {
      servers.delete(id);
      throw error;
    }
  },
  async close(id) {
    const server = servers.get(id);
    if (!server) return false;
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    servers.delete(id);
    return true;
  },
});
const api = Object.freeze({
  commands: Object.freeze({
    registerCommand(id, callback) {
      if (!allowedCommands.has(id) || typeof callback !== 'function') throw Error('Invalid command');
      handlers.set(id, callback);
      return {
        dispose() {
          if (handlers.get(id) === callback) handlers.delete(id);
        },
      };
    },
  }),
  http: localHttp,
  workspace: Object.freeze({
    current() {
      const request=requests.getStore();
      if (!trusted || !request || request.closed) throw Error('host.trusted is required during a command');
      return request.workspace ? {...request.workspace} : null;
    },
  }),
  window: Object.freeze({
    openExternal,
    showMessage(message) {
      process.parentPort.postMessage({ type: 'message', requestId: requests.getStore()?.id, message: String(message) });
    },
  }),
});

process.parentPort.on('message', async ({ data }) => {
  const { requestId, type } = data;
  if (type === 'host-response') {
    const call=hostCalls.get(data.callId);
    if (!call) return;
    hostCalls.delete(data.callId);
    clearTimeout(call.timer);
    if (data.error) call.reject(Error(data.error));
    else call.resolve(data.result);
    return;
  }
  try {
    let result = null;
    if (type === 'activate') {
      localHttpAllowed = data.localHttp === true;
      trusted = data.trusted === true;
      for (const command of data.commands) allowedCommands.add(command);
      if (data.restricted) {
        const source = require('node:fs').readFileSync(data.entry, 'utf8');
        restrictedDispatch = await require('./restrictedExtension.cjs').activateRestricted(source, data.commands);
        process.parentPort.postMessage({ type: 'response', requestId, result });
        return;
      }
      const module = data.nodeRuntime ? await import(pathToFileURL(data.entry).href) : require(data.entry);
      const extension = module.activate ? module : module.default;
      if (typeof extension?.activate !== 'function') throw Error('Extension must export activate(mira)');
      await extension.activate(api);
    } else if (type === 'execute') {
      if (restrictedDispatch) {
        result = restrictedDispatch(data.command, data.input);
        process.parentPort.postMessage({ type: 'response', requestId, result });
        return;
      }
      const handler = handlers.get(data.command);
      if (!handler) throw Error('Command not registered by extension');
      const request={id:requestId,workspace:data.workspace,closed:false};
      try { result=(await requests.run(request,handler,data.input)) ?? null; }
      finally { request.closed=true; }
    } else {
      throw Error('Unknown request');
    }
    process.parentPort.postMessage({ type: 'response', requestId, result });
  } catch (error) {
    process.parentPort.postMessage({ type: 'response', requestId, error: String(error?.message ?? error) });
  }
});
