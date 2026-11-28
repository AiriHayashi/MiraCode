import { useLocale } from "./i18n";
import React, { useState } from 'react';

export default function DeclarativePanel({ panel, onClose, compact = false }) {
  const { t: uiText } = useLocale();
  const [values, setValues] = useState({});
  const [result, setResult] = useState('');
  function execute(node) {
    if (node.action === 'count') {
      const input = values[node.input] || '';
      setResult(uiText("ui.34bae1b87616", [Array.from(input).length, input ? input.split(/\r\n|\n|\r/).length : 0]));
    } else if (node.action === 'notify') {
      setResult(node.message);
    }
  }
  return <section aria-label={panel.title} className={`flex min-h-0 flex-col rounded-t-xl border-t border-neutral-200 bg-white text-xs ${compact ? 'max-h-[210px]' : 'h-[min(310px,60vh)]'}`}>
    <header className="mira-titlebar flex items-center justify-between px-3 py-2">
      <strong>{panel.title}</strong><button type="button" onClick={onClose}>{uiText("ui.f6c244f98893")}</button>
    </header>
    <div className="min-h-0 space-y-2 overflow-auto p-3">
      {panel.nodes.map(node => {
        if (node.type === 'text') return <p key={node.id} className="whitespace-pre-wrap break-words">{node.text}</p>;
        if (node.type === 'list') return <ul key={node.id} className="list-disc space-y-1 pl-4">{node.items.map((item, index) => <li key={index}>{item}</li>)}</ul>;
        if (node.type === 'input') return <label key={node.id} className="block">{node.label}
          <textarea rows={3} maxLength={4000} className="mt-1 block w-full rounded-md border border-neutral-200 p-2"
            value={values[node.id] || ''} onChange={event => setValues({ ...values, [node.id]: event.target.value })} /></label>;
        return <button key={node.id} type="button" className="mira-primary rounded-md px-2 py-1" onClick={() => execute(node)}>{node.label}</button>;
      })}
      <p role="status">{result}</p>
    </div>
  </section>;
}
