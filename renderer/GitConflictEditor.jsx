import { useLocale } from "./i18n";
import React, { useState } from 'react';

export default function GitConflictEditor({ conflict, busy, onSave }) {
  const { t: uiText } = useLocale();
  const [text, setText] = useState(conflict.current);
  const [side, setSide] = useState('');
  return <div className="space-y-2 px-2 pb-2">
    <div className="flex flex-wrap gap-1">
      {[['ours', uiText("ui.62d350c4abed")], ['theirs', uiText("ui.fba57c620414")]].filter(([key]) => conflict[key] !== null).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={side === key} className="mira-status-action"
          onClick={() => setSide(side === key ? '' : key)}>{label}{uiText("ui.3bdf06204482")}</button>)}
    </div>
    {side && <>
      <pre className="max-h-24 overflow-auto whitespace-pre-wrap border border-neutral-200 p-2">{conflict[side]}</pre>
      <button type="button" className="mira-status-action" disabled={busy}
        onClick={() => { setText(conflict[side]); setSide(''); }}>{uiText("ui.534883a8a3d1")}</button>
    </>}
    <textarea aria-label={uiText("ui.573d3996ea59")} rows={6} className="w-full rounded border border-neutral-200 p-2 font-mono"
      value={text} disabled={busy} onChange={event => setText(event.target.value)} />
    <button type="button" className="mira-primary rounded px-2 py-1" disabled={busy} onClick={() => onSave(text)}>{uiText("ui.9e3c3adee9c5")}</button>
  </div>;
}
