import { useLocale } from "./i18n";
import React, { useEffect, useState } from 'react';

// Sandboxed, in-memory preview: no Node/Electron access and no project-file access.
const HTML_FILE = /\.html?$/i;
const PREVIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'";

function buildDocument(html) {
  // The CSP is enforced by the iframe's own document. A sandbox without
  // allow-same-origin isolates the page from MiraCode's origin.
  const policy = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  const doctype = html.match(/^\s*<!doctype html\s*>/i)?.[0] || '';
  return '<!doctype html>' + policy + html.slice(doctype.length);
}

export default function HtmlLivePreview({ filename, html, onClose }) {
  const { t: uiText } = useLocale();
  const isHtml = HTML_FILE.test(filename || '');
  const [live, setLive] = useState(true);
  const [revision, setRevision] = useState(0);
  const [rendered, setRendered] = useState('');
  useEffect(() => {
    if (!isHtml || !live) return;
    const timer = setTimeout(() => setRendered(buildDocument(html || '')), 300);
    return () => clearTimeout(timer);
  }, [html, isHtml, live]);
  const refresh = () => { setRendered(buildDocument(html || '')); setRevision(x => x + 1); };
  return <section className="flex h-[300px] shrink-0 flex-col border-t border-neutral-200 bg-white text-[11px]" aria-label={uiText("ui.6fcfa3f744b1")}>
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-neutral-200 px-3">
      <strong className="mr-auto text-[12px]">{uiText("ui.6fcfa3f744b1")}</strong>
      <label className="flex items-center gap-1"><input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} />{uiText("ui.b64ac05f17e6")}</label>
      <button type="button" className="rounded px-2 py-1 hover:bg-neutral-100" onClick={refresh} disabled={!isHtml}>{uiText("ui.3055a035f0eb")}</button>
      <button type="button" className="rounded px-2 py-1 hover:bg-neutral-100" onClick={onClose}>{uiText("ui.f6c244f98893")}</button>
    </div>
    {isHtml ? <iframe key={`${filename}:${revision}`} title={`Preview: ${filename}`} srcDoc={rendered} sandbox="allow-scripts" referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 border-0 bg-white" /> :
      <div className="flex flex-1 items-center justify-center text-neutral-500">{uiText("ui.ebad87e67c37")}</div>}
  </section>;
}
