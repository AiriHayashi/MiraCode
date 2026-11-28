import { useLocale } from "./i18n";
import React, { useState } from 'react';

export const toolbarDefaults = ['save', 'console', 'terminal'];
const layoutKey = 'mira.workspace-layout.v1';

export function readLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey));
    return {
      pins: Array.isArray(saved?.pins) ? saved.pins.filter(id => typeof id === 'string') : toolbarDefaults,
      height: Number.isFinite(saved?.height) ? Math.max(155, Math.min(650, saved.height)) : null,
      tasks: Array.isArray(saved?.tasks) ? saved.tasks.filter(task => typeof task?.id === 'string' &&
        typeof task.name === 'string' && typeof task.command === 'string') : [],
    };
  } catch { return { pins: toolbarDefaults, height: null, tasks: [] }; }
}

export function writeLayout(next) {
  localStorage.setItem(layoutKey, JSON.stringify(next));
}

export function WorkspaceTools({ layout, update, tools, projectId, onRun, onClose }) {
  const { t: uiText } = useLocale();
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');
  function storeTask(event) {
    event.preventDefault();
    if (!name.trim() || !command.trim()) return;
    const task = { id: editing || crypto.randomUUID(), name: name.trim(), command: command.trim() };
    update({ tasks: editing ? layout.tasks.map(item => item.id === editing ? task : item) : [...layout.tasks, task] });
    setName(''); setCommand(''); setEditing(null);
  }
  return <section className="flex h-[310px] min-h-0 flex-col rounded-t-xl border-t border-neutral-200 bg-white text-xs" aria-label={uiText("ui.cae6357e5163")}>
    <header className="mira-titlebar flex items-center justify-between px-3 py-2"><strong>{uiText("ui.cae6357e5163")}</strong><button onClick={onClose}>{uiText("ui.f6c244f98893")}</button></header>
    <div className="min-h-0 space-y-4 overflow-auto p-3">
      <fieldset>
        <legend className="mb-2 font-semibold">{uiText("ui.456f6df1edb4")}</legend>
        <div className="flex flex-wrap gap-2">{tools.map(tool => <label key={tool.id} className="rounded-md border border-neutral-200 px-2 py-1">
          <input type="checkbox" checked={layout.pins.includes(tool.id)} onChange={event => {
            update({ pins: event.target.checked ? [...layout.pins, tool.id] : layout.pins.filter(id => id !== tool.id) });
          }} /> {tool.label}
        </label>)}</div>
      </fieldset>
      <label className="flex items-center justify-between gap-3">{uiText("ui.9f9e657d9206")}<input type="range" aria-label={uiText("ui.9f9e657d9206")} min={155} max={650} value={layout.height ?? 300}
          onChange={event => update({ height: Number(event.target.value) })} />
        <button type="button" onClick={() => update({height: null})}>{uiText("ui.02ad9e465c41")}</button>
      </label>
      <div>
        <h3 className="mb-2 font-semibold">{uiText("ui.7424740661d8")}</h3>
        {layout.tasks.map(task => <div key={task.id} className="flex items-center gap-2 border-b border-neutral-200 py-1">
          <span title={task.command} className="min-w-0 flex-1 truncate">{task.name}</span>
          <button disabled={!projectId} onClick={() => onRun(task)}>{uiText("ui.77721d5dea60")}</button>
          <button onClick={() => { setEditing(task.id); setName(task.name); setCommand(task.command); }}>{uiText("ui.11f9049ddab5")}</button>
          <button onClick={() => {
            update({ tasks: layout.tasks.filter(item => item.id !== task.id) });
            if (editing === task.id) { setEditing(null); setName(''); setCommand(''); }
          }}>{uiText("ui.e9653dc3edcb")}</button>
        </div>)}
        <form onSubmit={storeTask} className="mt-2 flex flex-wrap gap-2">
          <input className="min-w-0 rounded border border-neutral-200 p-1" aria-label={uiText("ui.6df53cb89465")} placeholder={uiText("ui.d2f8f71e240d")} maxLength={80} value={name} onChange={event => setName(event.target.value)} />
          <input className="min-w-0 flex-1 rounded border border-neutral-200 p-1" aria-label={uiText("ui.1a011232cbfb")} placeholder={uiText("ui.328e123c6385")} maxLength={2000} value={command} onChange={event => setCommand(event.target.value)} />
          <button className="rounded border border-neutral-200 px-2" disabled={!name.trim() || !command.trim()}>{editing ? uiText("ui.3055a035f0eb") : uiText("ui.866b1f9bf828")}</button>
        </form>
      </div>
    </div>
  </section>;
}

export function ExtensionPanel({ extension, command, onRun, onClose }) {
  const { t: uiText } = useLocale();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  return <section className="flex h-[260px] flex-col rounded-t-xl border-t border-neutral-200 bg-white text-xs" aria-label={command.title}>
    <header className="mira-titlebar flex justify-between px-3 py-2">
      <strong>{extension.name} · {command.title}</strong><button onClick={onClose}>{uiText("ui.f6c244f98893")}</button>
    </header>
    <pre className="flex-1 overflow-auto whitespace-pre-wrap break-all p-3" aria-live="polite">{output}</pre>
    <form className="flex gap-2 p-3" onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      try {
        const result = await onRun(input);
        setOutput(typeof result === 'string' ? result : JSON.stringify(result, null, 2) || '');
      } catch (error) { setOutput(error.message); }
      finally { setBusy(false); }
    }}>
      <input className="min-w-0 flex-1 rounded border border-neutral-200 p-1" aria-label={uiText("ui.549a6b0fbf06")} value={input} maxLength={4000} onChange={event => setInput(event.target.value)} />
      <button disabled={busy}>{busy ? uiText("ui.39ba3f0f4bb9") : uiText("ui.77721d5dea60")}</button>
    </form>
  </section>;
}
