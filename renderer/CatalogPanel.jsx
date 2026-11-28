import { useLocale } from "./i18n";
import React, { useState } from 'react';

const key = 'mira.catalog-url.v1';

export default function CatalogPanel({ onInstalled }) {
  const { t: uiText } = useLocale();
  const [url, setUrl] = useState(() => localStorage.getItem(key) || '');
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(action) {
    setMessage('');
    setBusy(true);
    try { await action(); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <div className="space-y-2">
    <form className="flex gap-2" onSubmit={event => {
      event.preventDefault();
      run(async () => {
        setItems(null);
        const result = await window.mira.listCatalog(url.trim());
        localStorage.setItem(key, url.trim());
        setItems(result);
      });
    }}>
      <input type="url" value={url} required aria-label={uiText("ui.4999b11fe903")} placeholder={uiText("ui.8b9f2baf9c73")}
        disabled={busy} onChange={event => { setUrl(event.target.value); setItems(null); }}
        className="min-w-0 flex-1 rounded-md border border-neutral-200 px-2 py-1" />
      <button disabled={busy || !url.trim()} className="rounded-md border border-neutral-200 px-2 py-1">{uiText("ui.a5f05f6f91d3")}</button>
    </form>
    {busy && <p role="status">{uiText("ui.ff6758c17d27")}</p>}
    {items?.length === 0 && <p>{uiText("ui.7896a32a9314")}</p>}
    {items?.map(item => <div key={`${item.kind}:${item.url}`} className="flex items-center justify-between gap-2 border-t border-neutral-200 py-2">
      <span className="min-w-0 truncate" title={item.url}>{item.kind === 'theme' ? uiText("ui.e94d83648592") : uiText("ui.12bebbe2aa07")} · {item.name}</span>
      <button type="button" disabled={busy} className="shrink-0 rounded-md border border-neutral-200 px-2 py-1" onClick={() => run(async () => {
        const result = await window.mira.installCatalogItem(item);
        if (!result) return;
        await onInstalled(item.kind);
        setMessage(item.kind === 'theme' ? uiText("ui.cb0d5e038fc0") : uiText("ui.d74ddea5a24a"));
      })}>{uiText("ui.d91017c932b5")}</button>
    </div>)}
    {message && <p role="status">{message}</p>}
  </div>;
}
