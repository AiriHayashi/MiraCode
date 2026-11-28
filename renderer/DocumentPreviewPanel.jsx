import { useLocale } from "./i18n";
import { isMarkdownPath, renderMarkdown } from './markdownPreview';
import React, { useEffect, useMemo, useState } from 'react';

const tags = new Set([
  'a','blockquote','br','caption','code','del','div','em','h1','h2','h3','h4','h5','h6',
  'hr','input','kbd','li','ol','p','pre','s','span','strong','table','tbody','td','th','thead','tr','ul',
]);

export function cleanPreview(html) {
  if (typeof html !== 'string' || html.length > 1000000) throw new Error('プレビューの出力形式またはサイズが不正です。');
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll('*')) {
    const tag = element.localName;
    if (tag === 'img') {
      element.replaceWith(document.createTextNode(element.getAttribute('alt') || ''));
      continue;
    }
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !tags.has(tag) ||
      (tag === 'input' && element.getAttribute('type') !== 'checkbox')) {
      element.remove();
      continue;
    }
    const checked = tag === 'input' && element.hasAttribute('checked');
    const start = tag === 'ol' ? element.getAttribute('start') : null;
    for (const attr of [...element.attributes]) element.removeAttribute(attr.name);
    if (tag === 'input') {
      element.type = 'checkbox';
      element.disabled = true;
      if (checked) element.setAttribute('checked', '');
    }
    if (start && /^\d{1,9}$/.test(start)) element.setAttribute('start', start);
  }
  return template.innerHTML;
}

export default function DocumentPreviewPanel({ title, projectId, path, content, renderPreview = renderMarkdown, onClose, onOpenEditor, inEditor = false }) {
  const { t: uiText } = useLocale();
  const [result, setResult] = useState(null);
  const isMarkdown = isMarkdownPath(path);

  const builtIn = renderPreview === renderMarkdown;
  const immediate = useMemo(() => {
    if (!isMarkdown || !builtIn) return null;
    try { return {html:cleanPreview(renderMarkdown({document:{path,content}}))}; }
    catch (error) { return {error:error.message}; }
  },[isMarkdown,builtIn,path,content]);

  useEffect(() => {
    if (!isMarkdown || builtIn) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const html = cleanPreview(await renderPreview({document: {path, content}}));
        if (current) setResult({projectId, path, html});
      } catch (error) {
        if (current) setResult({projectId, path, error: error.message});
      }
    }, 100);
    return () => { current = false; clearTimeout(timer); };
  }, [isMarkdown, builtIn, projectId, path, content, renderPreview]);

  const visible = builtIn ? immediate : isMarkdown && result?.path === path && result?.projectId === projectId ? result : null;
  return <section className={`flex min-h-0 flex-col border-neutral-200 bg-white text-xs ${inEditor ? "mira-live-preview min-w-0 flex-1" : "h-[min(350px,60vh)] rounded-t-xl border-t"}`} aria-label={title}>
    <header className="mira-titlebar flex shrink-0 items-center justify-between gap-2 px-3 py-2">
      <strong className="truncate">{title}</strong>
      <div className="flex shrink-0 items-center gap-2">
        {onOpenEditor && <button type="button" onClick={onOpenEditor}>{uiText("ui.b689d63525ca")}</button>}
        <button type="button" onClick={onClose}>{uiText("ui.f6c244f98893")}</button>
      </div>
    </header>
    {!isMarkdown ? <p className="p-3">{uiText("ui.f96f2d3913f2")}</p>
      : !visible ? <p className="p-3" role="status">{uiText("ui.6dc96d99ab72")}</p>
      : visible.error ? <p className="p-3 text-red-600" role="alert">{visible.error}</p>
      : <div className="mira-markdown-preview min-h-0 flex-1 overflow-auto px-4 py-3" dangerouslySetInnerHTML={{__html:visible.html}} />}
  </section>;
}
