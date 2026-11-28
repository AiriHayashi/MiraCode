import { useLocale } from "./i18n";
import React, { useState } from 'react';
import { cleanPreview } from './DocumentPreviewPanel';

const policy = "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";

export default function IsolatedExtensionView({ title, onRun, onClose }) {
  const { t: uiText } = useLocale();
  const [input, setInput] = useState('');
  const [html, setHtml] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <section aria-label={title} className="flex h-[300px] min-h-0 flex-col border-t border-neutral-200 bg-white text-xs">
    <header className="mira-titlebar flex items-center justify-between px-3 py-2">
      <strong>{title}</strong><button type="button" onClick={onClose}>{uiText("ui.f6c244f98893")}</button>
    </header>
    <form className="flex gap-2 p-2" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setError('');
      try { setHtml(cleanPreview(await onRun({input}))); }
      catch (failure) { setError(failure.message); }
      finally { setBusy(false); }
    }}>
      <input className="min-w-0 flex-1 rounded border border-neutral-200 p-1" aria-label={uiText("ui.609856521c07")}
        maxLength={4000} value={input} onChange={event => setInput(event.target.value)} />
      <button disabled={busy}>{busy ? uiText("ui.f2f8e52eed9b") : uiText("ui.c6534e9c9ba6")}</button>
    </form>
    {error && <p role="alert" className="px-2">{error}</p>}
    {html && <iframe title={title} sandbox="" referrerPolicy="no-referrer" className="min-h-0 flex-1 border-0"
      srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">
      <style>html{color-scheme:light dark;font:14px system-ui;overflow-wrap:anywhere}body{margin:12px}td,th{padding:.3em;border:1px solid GrayText}pre{overflow:auto}</style>${html}`} />}
  </section>;
}
