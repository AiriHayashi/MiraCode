import { useLocale } from "./i18n";
import React, { useEffect, useState } from 'react';
import { History, X } from 'lucide-react';

export default function GitHistoryPanel({ projectId, file, onCompare, onClose }) {
  const { t: uiText } = useLocale();
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    window.mira.gitFileHistory(projectId, file.path)
      .then(value => { if (live) setEntries(value); })
      .catch(failure => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [projectId, file.path]);

  return <section aria-label={uiText("ui.ad9246a2af7c")} className="flex h-[245px] shrink-0 flex-col border-t border-neutral-200 bg-white text-xs">
    <header className="flex items-center gap-2 px-3 py-2">
      <History size={14} aria-hidden="true" />
      <strong className="min-w-0 flex-1 truncate">{file.name}{uiText("ui.8abe717aa169")}</strong>
      <button className="mira-status-action" type="button" aria-label={uiText("ui.3343313a4cec")} onClick={onClose}><X size={14} /></button>
    </header>
    <div className="min-h-0 flex-1 overflow-auto px-3 pb-2">
      {error ? <p role="alert">{error}</p> : entries === null ? <p role="status">{uiText("ui.e882d3a58f04")}</p> :
        entries.length === 0 ? <p>{uiText("ui.5e1514fbd05b")}</p> :
        <ul>{entries.map(entry => <li key={entry.hash} className="border-t border-neutral-200">
          <button className="block w-full px-2 py-2 text-left hover:bg-neutral-100" type="button" onClick={() => onCompare(entry.hash)}>
            <span className="block font-medium">{entry.subject || entry.hash.slice(0, 10)}</span>
            <span className="text-neutral-500">{entry.author} · {entry.date.slice(0, 10)} · {entry.hash.slice(0, 10)}</span>
          </button>
        </li>)}</ul>}
    </div>
  </section>;
}
