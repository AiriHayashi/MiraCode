import { useLocale } from "./i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { X, Plus, History } from 'lucide-react';

const lightAnsi = {
  red: '#c23b42', green: '#387c51', yellow: '#947015',
  blue: '#236bb0', magenta: '#9853a1', cyan: '#237e87',
};
const darkAnsi = {
  red: '#f87171', green: '#86efac', yellow: '#facc15',
  blue: '#93c5fd', magenta: '#e9a8f2', cyan: '#67e8f9',
};

export function ShellView({ projectId, visible, onStatusChange, theme, github = false, task = null, debugFile = null, debugExtensionId = null }) {
  const { t: uiText } = useLocale();
  const hostRef = useRef(null);
  const termRef = useRef(null);
  const sessionRef = useRef(null);
  const initialTheme = useRef(theme);
  initialTheme.current = theme;
  const statusRef = useRef(onStatusChange);
  statusRef.current = onStatusChange;
  const [failure, setFailure] = useState('');
  const [restart, setRestart] = useState(0);

  useEffect(() => {
    if ((!projectId && !github) || !hostRef.current) return;
    let disposed = false;
    let opening = true;
    const pending = [];
    const term = new Terminal({
      fontFamily: 'SFMono-Regular, SF Mono, Menlo, Monaco, monospace',
      fontSize: 12, lineHeight: 1.35, cursorBlink: true, scrollback: 10000,
      theme: initialTheme.current,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current);
    termRef.current = term;
    const fitNow = () => {
      if (disposed || !hostRef.current?.clientWidth || !hostRef.current?.clientHeight) return;
      try {
        fit.fit();
        if (sessionRef.current) window.mira.terminalResize(sessionRef.current, term.cols, term.rows).catch(console.error);
      } catch (error) { console.error(error); }
    };
    const observer = new ResizeObserver(fitNow);
    observer.observe(hostRef.current);
    fitNow();
    const input = term.onData(data => {
      if (sessionRef.current) window.mira.terminalWrite(sessionRef.current, data).catch(console.error);
      else if (opening) pending.push(data);
    });
    const earlyEvents = [];
    const receiveData = ({ sessionId, data }) => {
      if (!disposed && sessionId === sessionRef.current) term.write(data);
    };
    const receiveExit = ({ sessionId, exitCode, signal }) => {
      if (disposed || sessionId !== sessionRef.current) return;
      sessionRef.current = null;
      term.writeln(`\r\n[Exit: ${exitCode ?? signal ?? 'unknown'}]`);
      if (!task && !debugFile && !github) setFailure(uiText('terminal.exited'));
      statusRef.current?.(exitCode === 0 ? 'ok' : 'error');
    };
    const duringOpen = handler => payload => {
      if (opening && earlyEvents.length < 128) earlyEvents.push(() => handler(payload));
      else handler(payload);
    };
    const offData = window.mira.onTerminalData(duringOpen(receiveData));
    const offExit = window.mira.onTerminalExit(duringOpen(receiveExit));
    const cols = term.cols || 80;
    const rows = term.rows || 24;
    const open = github ? window.mira.githubLogin(cols, rows)
      : debugExtensionId ? window.mira.debugExtension(projectId, cols, rows, debugFile, debugExtensionId)
      : debugFile ? window.mira.debugNode(projectId, cols, rows, debugFile)
      : task ? window.mira.terminalTask(projectId, cols, rows, task)
      : window.mira.terminalOpen(projectId, cols, rows);
    open
      .then(({ sessionId }) => {
        opening = false;
        if (!sessionId) { if (!disposed) setFailure(uiText("ui.16c10bc84606")); return; }
        if (disposed) { window.mira.terminalClose(sessionId).catch(() => {}); return; }
        sessionRef.current = sessionId;
        for (const data of pending) window.mira.terminalWrite(sessionId, data).catch(console.error);
        for (const replay of earlyEvents) replay();
        fitNow();
        term.focus();
      })
      .catch(error => {
        opening = false;
        if (!disposed) { setFailure(error.message.replace(/^Error invoking remote method [^:]+:[^ ]* /, '').replace(/^Error: /, '')); statusRef.current?.('error'); }
      });
    return () => {
      disposed = true;
      observer.disconnect(); input.dispose(); offData(); offExit();
      const id = sessionRef.current;
      sessionRef.current = null;
      if (id) window.mira.terminalClose(id).catch(() => {});
      term.dispose(); termRef.current = null;
    };
  }, [projectId, github, task, debugFile, debugExtensionId, restart]);

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (visible && termRef.current) {
      // ResizeObserver also handles re-showing a hidden tab.
      termRef.current.focus();
    }
  }, [visible]);

  return <div className="min-h-0 flex-1 flex-col" style={{ display: visible ? 'flex' : 'none' }}>
    {debugFile && !debugExtensionId && <div className="flex flex-wrap gap-1 border-b border-neutral-200 px-3 py-1 text-[11px]">
      {[[uiText("ui.788935e0a245"), 'cont'], [uiText("ui.0259fd6a7bf9"), 'next'], [uiText("ui.b1e84d37ea6a"), 'step'],
        [uiText("ui.472c720694de"), /\.py$/i.test(debugFile) ? 'return' : 'out'], [uiText("ui.d89d02d4d05b"), /\.py$/i.test(debugFile) ? 'where' : 'backtrace']].map(([label, command]) =>
        <button key={command} type="button" className="mira-status-action" onClick={() => {
          const id = sessionRef.current;
          if (id) window.mira.terminalWrite(id, command + '\r').catch(error => setFailure(error.message));
        }}>{label}</button>)}
    </div>}
    <div className="min-h-0 flex-1 overflow-hidden px-2 py-2" ref={hostRef} onClick={() => termRef.current?.focus()} />
    {failure && <div className="flex items-center gap-2 px-3 py-1 text-[10px] text-red-600">
      <span>{failure}</span>
      {!task && !debugFile && !github && <button type="button" className="mira-status-action shrink-0" onClick={() => {
        setFailure(''); setRestart(value => value + 1);
      }}>{uiText('terminal.restart')}</button>}
    </div>}
  </div>;
}

export default function TerminalPanel({ headerAction, projectId, visible = true, onClose, onStatusChange, settings }) {
  const { t: uiText } = useLocale();
  const colors = settings?.colors;
  const dark = settings?.theme === 'dark';
  const theme = useMemo(() => ({
    ...(dark ? darkAnsi : lightAnsi),
    background: colors?.surface ?? (dark ? '#222222' : '#ffffff'),
    foreground: colors?.text ?? (dark ? '#e5e5e5' : '#303030'),
    cursor: colors?.accent ?? '#007aff',
    selectionBackground: colors?.selection ?? (dark ? '#374151' : '#cfe5ff'),
    ...settings?.terminal,
  }), [colors, dark, settings?.terminal]);
  const [sessions, setSessions] = useState([1]);
  const [active, setActive] = useState(1);
  const [nextId, setNextId] = useState(2);
  const [archives, setArchives] = useState([]);
  const [archiveText, setArchiveText] = useState('');
  const [archiveId, setArchiveId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const currentProject = useRef(projectId);
  // Reset tabs on project change; ShellView cleanup closes old PTYs.
  useEffect(() => {
    if (currentProject.current === projectId) return;
    currentProject.current = projectId;
    setSessions([1]); setActive(1); setNextId(2);
    setArchiveId(null); setShowHistory(false);
  }, [projectId]);

  function addTerminal() {
    if (!projectId) return;
    const id = nextId;
    setNextId(id + 1);
    setSessions(old => [...old, id]);
    setActive(id); setArchiveId(null); setShowHistory(false);
  }
  function removeTerminal(id) {
    const rest = sessions.filter(item => item !== id);
    setSessions(rest);
    if (active === id) setActive(rest.at(-1) ?? null);
  }
  async function openHistory() {
    if (!projectId) return;
    try {
      const list = await window.mira.terminalArchives(projectId);
      setArchives(list); setShowHistory(true);
    } catch (error) { setArchiveText(error.message); setShowHistory(true); }
  }
  async function viewArchive(id) {
    try {
      setArchiveText(await window.mira.terminalArchiveRead(projectId, id));
      setArchiveId(id); setShowHistory(false);
    } catch (error) { setArchiveText(error.message); }
  }

  return <section className="flex h-[245px] min-h-[140px] shrink-0 flex-col border-t border-neutral-200" aria-label={uiText("ui.e0926fdac700")} style={{
    backgroundColor: theme.background,
    color: theme.foreground,
    borderColor: colors?.border,
    '--terminal-muted': colors?.muted ?? '#737373',
    '--terminal-button': colors?.button ?? '#f5f5f5',
  }}>
    <div className="flex h-9 shrink-0 items-center gap-1 px-3">
      <span className="mr-1 text-[11px] font-medium text-inherit">{uiText("ui.e0926fdac700")}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {sessions.map((id, index) => <div key={id} className={`flex shrink-0 items-center rounded-md text-[11px] ${active === id && !archiveId ? 'bg-[var(--terminal-button)] text-inherit' : 'text-[var(--terminal-muted)]'}`}>
          <button type="button" className="px-2 py-1" onClick={() => { setActive(id); setArchiveId(null); setShowHistory(false); }}>zsh {index + 1}</button>
          <button type="button" title={uiText("ui.48a509a0275c")} className="px-1 hover:text-inherit" onClick={() => removeTerminal(id)}><X size={11}/></button>
        </div>)}
      </div>
      <button type="button" title={uiText("ui.62ddaaee01b9")} aria-label={uiText("ui.62ddaaee01b9")} onClick={addTerminal} className="rounded-md p-1 text-[var(--terminal-muted)] hover:bg-[var(--terminal-button)]"><Plus size={15}/></button>
      <button type="button" title={uiText("ui.9a80e282e6da")} aria-label={uiText("ui.eaea7fd6336e")} onClick={openHistory} className="rounded-md p-1 text-[var(--terminal-muted)] hover:bg-[var(--terminal-button)]"><History size={15}/></button>
      {headerAction}
      <button type="button" title={uiText("ui.f6c244f98893")} onClick={onClose} className="rounded-md p-1 text-[var(--terminal-muted)] hover:bg-[var(--terminal-button)]"><X size={15}/></button>
    </div>
    <div className="flex min-h-0 flex-1 flex-col border-t border-neutral-100" style={{ borderColor: colors?.border }}>
      {sessions.map(id => <ShellView key={`${projectId}:${id}`} projectId={projectId} visible={visible && !showHistory && !archiveId && active === id} onStatusChange={onStatusChange} theme={theme} />)}
      {showHistory && <div className="min-h-0 flex-1 overflow-auto px-3 py-2 text-[11px]">
        <div className="mb-2 text-[var(--terminal-muted)]">{uiText("ui.ad481a527f24")}</div>
        {archives.length === 0 && <div className="text-[var(--terminal-muted)]">{uiText("ui.8f340d51f3e0")}</div>}
        {archives.map(item => <button type="button" key={item.id} onClick={() => viewArchive(item.id)} className="block w-full rounded-md px-2 py-1.5 text-left hover:bg-[var(--terminal-button)]">{new Date(item.date).toLocaleString('ja-JP')} · {Math.round(item.bytes / 1024)} KB</button>)}
      </div>}
      {archiveId && <div className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
        <button type="button" className="mb-2 text-[var(--terminal-muted)] underline" onClick={() => setArchiveId(null)}>{uiText("ui.056ea65ced33")}</button>
        <pre className="whitespace-pre-wrap break-all">{archiveText.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')}</pre>
      </div>}
    </div>
  </section>;
}
