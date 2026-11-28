import { createConnection } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export async function connectDebugSocket(path, child) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null || child.killed) break;
    try {
      return await new Promise((resolve, reject) => {
        const socket = createConnection(path);
        socket.once('error', reject);
        socket.once('connect', () => resolve(socket));
      });
    } catch { await sleep(80); }
  }
  throw Error('デバッガーのソケットに接続できません。');
}

export async function attachDap({ input, output, session, target, program = target, cwd, ruby, append }) {
  const {view} = session;
  let sequence = 0;
  let generation = 0;
  let threadId = 1;
  let buffer = Buffer.alloc(0);
  const pending = new Map();
  function send(command, args) {
    return new Promise((resolve, reject) => {
      const seq = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(seq);
        reject(Error('DAP timeout: ' + command));
      }, 5500);
      pending.set(seq, response => {
        clearTimeout(timer);
        if (response.success) resolve(response.body || {});
        else reject(Error(response.message || command));
      });
      const body = Buffer.from(JSON.stringify({seq,type:'request',command,arguments:args}));
      output.write(Buffer.concat([Buffer.from('Content-Length: ' + body.length + '\r\n\r\n'),body]));
    });
  }
  async function breakpoints(lines) {
    const result = await send('setBreakpoints', {source:{path:target},breakpoints:lines.map(line=>({line})),sourceModified:false});
    const problem = result.breakpoints?.find(item => item.verified === false);
    if (problem) view.error = problem.message || 'ブレークポイントを解決できません。';
  }
  let initializeEvent;
  const initialized = new Promise(resolve => { initializeEvent = resolve; });
  async function receive(message) {
    if (message.type === 'response') {
      const complete = pending.get(message.request_seq);
      pending.delete(message.request_seq);
      complete?.(message);
    }
    if (message.type !== 'event') return;
    if (message.event === 'initialized') initializeEvent();
    if (message.event === 'output' && typeof message.body?.output === 'string') append(message.body.output);
    if (message.event === 'terminated' || message.event === 'exited') { ++generation; view.phase = 'ended'; }
    if (message.event !== 'stopped') return;
    const snapshot = ++generation;
    threadId = message.body?.threadId ?? (await send('threads', {})).threads?.[0]?.id ?? 1;
    const stack = await send('stackTrace', {threadId,startFrame:0,levels:25});
    const frames = await Promise.all((stack.stackFrames || []).slice(0,25).map(async frame => {
      const variables = [];
      try {
        const scopes = await send('scopes', {frameId:frame.id});
        const scope = scopes.scopes?.find(item => item.presentationHint === 'locals' || /local/i.test(item.name)) ?? scopes.scopes?.[0];
        if (scope?.variablesReference) {
          const response = await send('variables', {variablesReference:scope.variablesReference,start:0,count:80});
          for (const item of (response.variables || []).slice(0,80)) variables.push({
            name:String(item.name).slice(0,120),value:String(item.value).slice(0,500),
          });
        }
      } catch (error) { view.error = error.message; }
      return {name:String(frame.name || ''),file:String(frame.source?.path || ''),line:frame.line,variables};
    }));
    if (snapshot !== generation || view.phase === 'ended') return;
    view.frames = frames;
    view.phase = 'paused';
  }
  const report = error => { view.error = error.message; };
  input.on('error', report);
  if (output !== input) output.on('error', report);
  input.on('data', chunk => {
    buffer = Buffer.concat([buffer,chunk]);
    while (buffer.length) {
      const split = buffer.indexOf('\r\n\r\n');
      if (split < 0 && buffer.length <= 1024) return;
      const size = Number(/^Content-Length: (\d+)/im.exec(buffer.subarray(0,split).toString())?.[1]);
      if (!Number.isSafeInteger(size) || size < 1 || size > 2000000 || split < 0 || split > 1024) {
        view.error = 'Invalid DAP frame';
        session.kill();
        return;
      }
      if (buffer.length < split + 4 + size) return;
      const packet = buffer.subarray(split + 4, split + 4 + size);
      buffer = buffer.subarray(split + 4 + size);
      try { void receive(JSON.parse(packet.toString('utf8'))).catch(report); }
      catch (error) { report(error); }
    }
  });
  const capabilities = await send('initialize', {adapterID:ruby?'rdbg':program!==target?'lldb':'mira',linesStartAt1:true,columnsStartAt1:true,pathFormat:'path'});
  const launch = send(ruby?'attach':'launch', ruby?{localfs:true,nonstop:false}:{program,cwd,stopOnEntry:true});
  // A stdio adapter can defer its launch response until configurationDone.
  const ready = Promise.race([initialized, sleep(5500, undefined, {ref:false}).then(() => { throw Error('DAP initialized timeout'); })]);
  await Promise.race([ready, launch.then(() => ready)]);
  await breakpoints(session.lines);
  session.command = async (action, lines) => {
    if (action === 'breakpoints') return breakpoints(lines);
    const command = {continue:'continue',next:'next',step:'stepIn',out:'stepOut'}[action];
    ++generation;
    view.phase = 'running';
    view.frames = [];
    try { await send(command, {threadId}); }
    catch (error) { view.phase = 'paused'; throw error; }
  };
  view.phase = 'running';
  if (ruby || capabilities.supportsConfigurationDoneRequest) await send('configurationDone', {});
  await launch;
}
