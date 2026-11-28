import React, { useEffect, useState } from 'react';
import { useLocale } from './i18n';

export default function GuiDebuggerPanel({ session, breakpoints, onToggleBreakpoint, onClose }) {
  const {t} = useLocale();
  const [snapshot, setSnapshot] = useState(null);
  const [frameIndex, setFrameIndex] = useState(0);
  const [watch, setWatch] = useState('');
  const [watches, setWatches] = useState([]);
  const [error, setError] = useState('');
  const [line, setLine] = useState('');
  useEffect(() => {
    let live = true;
    async function poll() {
      try {
        const state = await window.mira.debugGuiState();
        if (live) setSnapshot(state);
      } catch (error) { if (live) setError(error.message); }
    }
    void poll();
    const timer = setInterval(poll, 250);
    return () => { live = false; clearInterval(timer); };
  }, [session]);
  async function run(action) {
    try {
      setError('');
      await window.mira.debugGuiCommand(action);
      setFrameIndex(0);
    } catch (error) { setError(error.message); }
  }
  const frame = snapshot?.frames[frameIndex];
  const variables = frame?.variables || [];
  return <section className="flex h-[min(390px,65vh)] min-h-0 flex-col overflow-hidden bg-white text-xs" aria-label={t('debug.gui')}>
    <header className="mira-titlebar flex items-center gap-2 px-3 py-2">
      <strong>{t('debug.gui')}</strong><span className="truncate">{session.name}</span>
      <span className="ml-auto" role="status">{t('debug.' + (snapshot?.phase || 'starting'))}</span>
      <button type="button" onClick={onClose}>{t('debug.stop')}</button>
    </header>
    <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
      <div className="flex flex-wrap gap-2">
        {['continue','next','step','out'].map(action => <button key={action} type="button" className="mira-status-action"
          disabled={snapshot?.phase !== 'paused'} onClick={() => run(action)}>{t('debug.' + action)}</button>)}
      </div>
      <form className="my-2 flex flex-wrap items-center gap-2" onSubmit={event => {
        event.preventDefault();
        if (Number(line) > 0) onToggleBreakpoint(Number(line), session.path);
        setLine('');
      }}>
        <input type="number" step="1" min="1" max="1000000" aria-label={t('debug.breakpoint')} placeholder={t('debug.breakpoint')}
          className="w-28 rounded border border-neutral-200 px-2 py-1" value={line} onChange={event => setLine(event.target.value)} />
        <button type="submit" className="mira-status-action">{t('debug.toggleBreakpoint')}</button>
        {breakpoints.map(line => <button className="mira-status-action" title={t('debug.toggleBreakpoint')} type="button"
          key={line} onClick={() => onToggleBreakpoint(line, session.path)}>{line} ×</button>)}
      </form>
      {snapshot?.phase === 'paused' && <>
        <h3 className="font-semibold">{t('debug.stack')}</h3>
        <ol className="mb-2 max-h-24 overflow-auto">
          {snapshot.frames.map((entry,index) => <li key={index}><button type="button" aria-pressed={index === frameIndex}
            className="mira-status-action max-w-full truncate" title={entry.file} onClick={() => setFrameIndex(index)}>
            {entry.name} · {entry.file.split(/[\\/]/).at(-1)}:{entry.line}</button></li>)}
        </ol>
        <h3 className="font-semibold">{t('debug.locals')}</h3>
        <form className="my-1 flex gap-1" onSubmit={event => {
          event.preventDefault();
          const name = watch.trim();
          if (name && !watches.includes(name) && watches.length < 20) setWatches([...watches,name]);
          setWatch('');
        }}>
          <input aria-label={t('debug.watch')} placeholder={t('debug.watch')} value={watch} maxLength={80}
            onChange={event => setWatch(event.target.value)} className="min-w-0 flex-1 rounded border border-neutral-200 px-2 py-1" />
          <button className="mira-status-action" type="submit">{t('debug.addWatch')}</button>
        </form>
        {watches.map(name => <div key={name} className="flex items-center justify-between gap-2 border-b border-neutral-200 py-1">
          <code className="min-w-0 break-all">{name} = {variables.find(entry => entry.name === name)?.value ?? t('debug.notInScope')}</code>
          <button type="button" aria-label={t('debug.removeWatch', [name])}
            onClick={() => setWatches(watches.filter(entry => entry !== name))}>×</button>
        </div>)}
        <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-2">
          {variables.map(entry => <React.Fragment key={entry.name}><dt className="break-all">{entry.name}</dt>
            <dd className="break-all font-mono">{entry.value}</dd></React.Fragment>)}
        </dl>
      </>}
      {(error || snapshot?.error) && <p role="alert" className="whitespace-pre-wrap text-red-600">{error || snapshot.error}</p>}
      {snapshot?.output && <details><summary>{t('debug.output')}</summary><pre className="whitespace-pre-wrap break-all">{snapshot.output}</pre></details>}
    </div>
  </section>;
}
