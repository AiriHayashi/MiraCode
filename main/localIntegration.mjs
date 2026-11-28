import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const commands = Object.freeze({
  'editor.show-git': 'toggleGit',
  'editor.show-palette': 'showCommands',
});

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw Object.assign(Error('JSON body required'), {status:415});
  }
  let size = 0;
  const blocks = [];
  for await (const block of request) {
    size += block.length;
    if (size > 4096) throw Object.assign(Error('Body too large'), {status:413});
    blocks.push(block);
  }
  try { return JSON.parse(Buffer.concat(blocks)); }
  catch { throw Object.assign(Error('Invalid JSON'), {status:400}); }
}

export function createLocalIntegration({ version, dispatch, load = async () => null, save = async () => {} }) {
  let active;
  let queue = Promise.resolve();
  let pending = 0;
  function run(operation) {
    const task = queue.then(operation);
    queue = task.catch(() => {});
    return task;
  }
  async function stop() {
    if (!active) return;
    const {server} = active;
    active = undefined;
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
  async function start(record) {
    const state = {token:record?.token ?? randomBytes(32).toString('hex')};
    state.server = createServer({headersTimeout:5000,requestTimeout:8000}, (request, response) => {
      void handle(state, request, response);
    });
    state.server.setTimeout(8000, socket => socket.destroy());
    state.server.maxConnections = 16;
    await new Promise((resolve,reject) => {
      state.server.once('error',reject);
      state.server.listen(record?.port ?? 0,'127.0.0.1',resolve);
    });
    state.port = state.server.address().port;
    state.url = 'http://127.0.0.1:' + state.port;
    active = state;
    if (!record) {
      try { await save({port:state.port,token:state.token}); }
      catch (error) { await stop(); throw error; }
    }
    return status();
  }
  function restore() {
    return run(async () => {
      const stored = await load();
      if (!active && stored) await start(stored);
    });
  }
  function change(enabled, rotate = false) {
    return run(async () => {
      if (!enabled) {
        await save(null);
        await stop();
        return status();
      }
      if (!active) await start(await load());
      if (rotate) {
        const token = randomBytes(32).toString('hex');
        await save({port:active.port,token});
        active.token = token;
      }
      return status();
    });
  }
  function status() {
    return active ? {enabled:true,url:active.url,token:active.token} : {enabled:false};
  }
  async function handle(state, request, response) {
    const send = (code, data) => {
      response.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',Connection:'close'});
      response.end(JSON.stringify(data));
    };
    const token = state.token;
    const expected = Buffer.from('Bearer ' + token);
    const actual = Buffer.from(request.headers.authorization || '');
    if (active !== state || request.headers.host !== '127.0.0.1:' + state.server.address()?.port ||
        request.headers.origin !== undefined || request.headers['sec-fetch-site'] !== undefined ||
        actual.length !== expected.length || !timingSafeEqual(expected,actual)) return send(403,{error:'forbidden'});
    if (request.method === 'GET' && request.url === '/v1/status') return send(200,{version:version(),apiVersion:1});
    if (request.method === 'GET' && request.url === '/v1/commands') return send(200,{commands:Object.keys(commands)});
    const command = request.url?.match(/^\/v1\/commands\/([a-z.-]+)$/)?.[1];
    const open = request.url === '/v1/editor/open';
    if (request.method !== 'POST' || (!open && !Object.hasOwn(commands, command))) return send(404,{error:'not_found'});
    if (pending >= 4) return send(429,{error:'busy'});
    ++pending;
    try {
      let payload;
      if (open) {
        payload = await readBody(request);
        const file = payload?.path;
        if (typeof file !== 'string' || !file || file.length > 800 ||
            /[\\:\x00-\x1f]/.test(file) || file.split('/').some(part => !part || part === '.' || part === '..')) {
          return send(400,{error:'invalid_path'});
        }
      }
      const stillAuthorized = () => active === state && state.token === token;
      const result = stillAuthorized() && await dispatch(open ? 'openFile' : commands[command], payload?.path, stillAuthorized);
      if (!result) return send(409,{error:'editor_or_file_unavailable'});
      return send(202,{accepted:true});
    } catch (error) {
      return send(error.status || 500,{error:error.status ? error.message : 'request_failed'});
    } finally { --pending; }
  }
  return { status, change, restore, shutdown: () => run(stop) };
}
