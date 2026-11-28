import { debugLanguage } from '../shared/debugLanguages.mjs';
import { prepareNativeDebug } from './nativeDebug.mjs';
import os from 'node:os';
import path from 'node:path';
import { attachDap, connectDebugSocket } from './dapDebug.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pythonDebugSource } from './pythonDebugSource.mjs';

const steps = {continue:'resume',next:'stepOver',step:'stepInto',out:'stepOut'};
const validLines = lines => Array.isArray(lines) && lines.length <= 100 &&
  lines.every(line => Number.isInteger(line) && line > 0 && line <= 1000000);
const delay = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return timer; };

export function registerGuiDebug({ ipcMain, verifyRealPath, getRoot, activeProject, fs, authorizeAdapter }) {
  const sessions = new Map();
  const builds = new Map();
  function stop(sender) {
    const session = sessions.get(sender);
    if (!session) return;
    sessions.delete(sender);
    session.sender.removeListener('destroyed', session.dispose);
    session.kill();
  }
  function lookup(event) {
    const session = sessions.get(event.sender);
    if (!session || activeProject(event) !== session.project) throw Error('デバッグセッションがありません。');
    return session;
  }
  ipcMain.handle('debug:gui-start', async (event, project, relative, lines, extensionId) => {
    if (!project || project !== activeProject(event) || !validLines(lines)) throw Error('デバッグ対象が不正です。');
    const target = await verifyRealPath(project, relative);
    if (!(await fs.stat(target)).isFile()) throw Error('デバッグ対象はファイルを選択してください。');
    const adapter = extensionId ? await authorizeAdapter(event, extensionId, target) : null;
    if (extensionId && !adapter) return false;
    const language = !adapter && debugLanguage(target);
    if (!adapter && !language) throw Error('対応するデバッガーを選択してください。');
    const native = language === 'c' || language === 'cpp';
    const cwd = getRoot(project);
    const ruby = adapter?.protocol === 'ruby-dap';
    const directory = ruby || native ? await fs.mkdtemp(path.join(os.tmpdir(), 'mira-debug-')) : null;
    const cleanup = () => directory && fs.rm(directory,{recursive:true,force:true}).catch(()=>{});
    builds.get(event.sender)?.abort();
    let prepared;
    if (native) {
      const build = new AbortController();
      const cancel = () => build.abort();
      builds.set(event.sender,build);
      event.sender.once('destroyed',cancel);
      try {
        prepared = await prepareNativeDebug({fs,directory,source:target,language,cwd,signal:build.signal});
      } catch (error) {
        await cleanup();
        if (build.signal.aborted) return false;
        throw error;
      } finally {
        event.sender.removeListener('destroyed',cancel);
        if (builds.get(event.sender) === build) builds.delete(event.sender);
      }
    }
    const socket = directory && path.join(directory, 'dap');
    if (event.sender.isDestroyed() || project !== activeProject(event)) {
      if (directory) await fs.rm(directory, {recursive:true,force:true});
      return false;
    }
    stop(event.sender);
    const python = language === 'python';
    const args = native ? [] : ruby ? ['--no-rc','--open','--sock-path='+socket,'--',target]
      : adapter ? adapter.args.map(arg=>arg === '{file}' ? target : arg)
      : python ? ['-u','-c',pythonDebugSource,target,JSON.stringify(lines)] : ['--inspect-brk=127.0.0.1:0', target];
    const child = spawn(prepared?.executable || adapter?.executable || (python ? 'python3' : 'node'), args,
      {cwd, stdio:['pipe','pipe','pipe']});
    if (directory) child.once('close', () => { void fs.rm(directory, {recursive:true,force:true}).catch(() => {}); });
    const view = {phase:'starting', frames:[], output:'', error:''};
    const session = {sender:event.sender, project, view, command: null, lines, kill: () => child.kill(), dispose: () => stop(event.sender)};
    sessions.set(event.sender, session);
    event.sender.once('destroyed', session.dispose);
    const output = chunk => { view.output = (view.output + chunk).slice(-12000); };
    child.stdin.on('error', () => {});
    child.on('error', error => { view.phase = 'ended'; view.error = error.code === 'ENOENT' ? (python ? 'Python 3 が見つかりません。' : native ? 'lldb-dap が見つかりません。' : error.message) : error.message; });
    child.on('exit', (code, signal) => { view.phase = 'ended'; if (code) view.error ||= 'Exit ' + code; });
    if (adapter || native) {
      child.stderr.on('data', output);
      if (ruby) child.stdout.on('data', output);
      void (async () => {
        const wire = ruby ? await connectDebugSocket(socket, child) : null;
        if (wire) {
          session.kill = () => { wire.destroy(); child.kill(); };
          child.once('close', () => wire.destroy());
        }
        await attachDap({input:wire || child.stdout,output:wire || child.stdin,session,target,program:prepared?.program,cwd,ruby,append:output});
      })().catch(error => { view.error = error.message; session.kill(); });
    } else if (python) {
      session.command = async (action, lines) => {
        if (action !== 'breakpoints') view.phase = 'running';
        child.stdin.write(JSON.stringify({action, lines}) + '\n');
      };
      let buffer = '';
      child.stdout.setEncoding('utf8').on('data', chunk => {
        buffer += chunk;
        if (buffer.length > 2500000) { view.error = 'Debugger output limit'; child.kill(); return; }
        const parts = buffer.split('\n');
        buffer = parts.pop();
        for (const line of parts) {
          try {
            const data = JSON.parse(line);
            if (Array.isArray(data.frames)) {
              view.frames = data.frames;
              view.phase = 'paused';
              if (session.pendingLines !== session.lines) {
                session.pendingLines = session.lines;
                void session.command('breakpoints', session.lines);
              }
            }
            else if (typeof data.error === 'string') view.error = data.error;
          } catch { output(line); }
        }
      });
      child.stderr.on('data', output);
    } else {
      child.stdout.on('data', output);
      let stderr = '';
      let connected = false;
      child.stderr.on('data', chunk => {
        output(chunk);
        if (connected) return;
        stderr = (stderr + chunk).slice(-4000);
        const url = /Debugger listening on (ws:\/\/127\.0\.0\.1:\d{1,5}\/[a-f0-9-]+)\b/i.exec(stderr)?.[1];
        if (url) {
          connected = true;
          attachNode(session, child, url, target).catch(error => {
            view.error = error.message;
            child.kill();
          });
        }
      });
    }
    const timer = delay(() => {
      if (view.phase === 'starting') { view.error ||= 'Debugger startup timeout'; child.kill(); }
    }, 12000);
    child.once('close', () => clearTimeout(timer));
    return true;
  });
  ipcMain.handle('debug:gui-state', event => lookup(event).view);
  ipcMain.handle('debug:gui-command', async (event, action, lines) => {
    const session = lookup(event);
    if (action === 'stop') { stop(event.sender); return; }
    if (!Object.hasOwn(steps, action) && action !== 'breakpoints') throw Error('未対応のデバッグ操作です。');
    if (action === 'breakpoints') {
      if (!validLines(lines)) throw Error('ブレークポイントが不正です。');
      session.lines = lines;
      if (!session.command || session.view.phase !== 'paused') return;
    } else if (!session.command || session.view.phase !== 'paused') throw Error('一時停止中に使用できます。');
    await session.command(action, lines);
  });
}

async function attachNode(session, child, url, target) {
  const ws = new WebSocket(url);
  const {view} = session;
  const pending = new Map();
  const scripts = new Map();
  const breakpoints = new Map();
  let id = 0;
  let pausedSequence = 0;
  session.kill = () => { child.kill(); ws.close(); };
  child.once('exit', () => ws.close());
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const request = ++id;
      const timer = delay(() => { pending.delete(request); reject(Error('Inspector timeout')); }, 5000);
      pending.set(request, { resolve, reject, timer });
      try { ws.send(JSON.stringify({id:request, method, params})); }
      catch (error) { clearTimeout(timer); pending.delete(request); reject(error); }
    });
  }
  async function setBreakpoints(lines) {
    for (const [line, breakpointId] of breakpoints) {
      if (lines.includes(line)) continue;
      await send('Debugger.removeBreakpoint', {breakpointId});
      breakpoints.delete(line);
    }
    for (const line of lines) {
      if (breakpoints.has(line)) continue;
      const result = await send('Debugger.setBreakpointByUrl', {lineNumber:line - 1,url:pathToFileURL(target).href});
      breakpoints.set(line, result.breakpointId);
    }
  }
  ws.addEventListener('message', async ({data}) => {
    try {
      const message = JSON.parse(data);
      if (message.id) {
        const request = pending.get(message.id);
        if (!request) return;
        clearTimeout(request.timer);
        pending.delete(message.id);
        if (message.error) request.reject(Error(message.error.message));
        else request.resolve(message.result);
      } else if (message.method === 'Debugger.scriptParsed') {
        scripts.set(message.params.scriptId, message.params.url);
      } else if (message.method === 'Debugger.resumed') {
        ++pausedSequence;
        view.phase = 'running';
        view.frames = [];
      } else if (message.method === 'Runtime.executionContextDestroyed' && view.phase === 'running') {
        ws.close();
      } else if (message.method === 'Debugger.paused') {
        const sequence = ++pausedSequence;
        const frames = await Promise.all(message.params.callFrames.slice(0, 25).map(async frame => {
          const raw = scripts.get(frame.location.scriptId) || frame.url || '';
          const file = raw.startsWith('file:') ? fileURLToPath(raw) : raw;
          const local = frame.scopeChain.find(scope => scope.type === 'local' || scope.type === 'script');
          const result = local?.object.objectId ? await send('Runtime.getProperties', {objectId:local.object.objectId, ownProperties:true}) : null;
          const variables = (result?.result ?? []).filter(entry => entry.value).slice(0,80)
            .map(entry => ({name:entry.name,value:String(entry.value.description ?? entry.value.value ?? entry.value.type).slice(0,500)}));
          return {name:frame.functionName || '(module)',file,line:frame.location.lineNumber + 1,variables};
        }));
        if (sequence === pausedSequence && view.phase !== 'ended') { view.frames = frames; view.phase = 'paused'; await setBreakpoints(session.lines); }
      }
    } catch (error) { view.error = error.message; }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, {once:true});
    ws.addEventListener('error', () => reject(Error('Inspector connection failed')), {once:true});
    ws.addEventListener('close', () => reject(Error('Inspector closed')), {once:true});
  });
  await send('Runtime.enable');
  await send('Debugger.enable');
  await setBreakpoints(session.lines);
  session.command = (action, lines) => action === 'breakpoints' ? setBreakpoints(lines) : send('Debugger.' + steps[action]);
  await send('Runtime.runIfWaitingForDebugger');
}
