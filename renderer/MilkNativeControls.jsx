import React, { useId, useRef, useState } from 'react';

export function MilkTabs({ nodes, render, style, label }) {
  const [chosen,setChosen] = useState(0);
  const prefix = useId();
  const buttons = useRef([]);
  const index = Math.min(chosen, nodes.length - 1);
  return <div style={style}>
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1">
      {nodes.map((node,i) => <button type="button" key={node.attrs.id || i}
        ref={button => { buttons.current[i] = button; }}
        role="tab" id={prefix + '-tab-' + i} aria-controls={prefix + '-panel-' + i}
        aria-selected={i === index} tabIndex={i === index ? 0 : -1}
        className={`rounded-md px-2 py-1 ${i === index ? 'bg-neutral-100' : ''}`}
        onClick={() => setChosen(i)}
        onKeyDown={event => {
          const target = {ArrowRight:(i + 1) % nodes.length,ArrowLeft:(i + nodes.length - 1) % nodes.length,Home:0,End:nodes.length-1}[event.key];
          if (!Number.isInteger(target)) return;
          event.preventDefault();
          setChosen(target);
          buttons.current[target]?.focus();
        }}>{node.attrs.title || node.attrs.label || String(i+1)}</button>)}
    </div>
    {nodes.map((node,i) => <div key={node.attrs.id || i} role="tabpanel" id={prefix + '-panel-' + i}
      aria-labelledby={prefix + '-tab-' + i} hidden={i !== index}>{render(node,i)}</div>)}
  </div>;
}

export function MilkOverlay({ tag, label, open, style, children }) {
  const id = useId();
  const dialog = useRef(null);
  if (tag === 'Popover') return <div style={style}>
    <button type="button" className="mira-status-action" popoverTarget={id}>{label}</button>
    <div id={id} popover="auto" className="mira-popover rounded-md border border-neutral-200 p-3"
      style={{backgroundColor:'var(--mira-surface)',color:'var(--mira-text)'}}>{children}</div>
  </div>;
  return <div style={style}>
    <button type="button" className="mira-status-action" onClick={() => {
      if (!dialog.current.open) dialog.current.showModal();
    }}>{label}</button>
    <dialog ref={dialog} open={open} aria-label={label} className="mira-popover rounded-md border border-neutral-200 p-3"
      style={{backgroundColor:'var(--mira-surface)',color:'var(--mira-text)',
        ...(tag==='Sheet' && {margin:'auto auto 0',width:'min(100%, 640px)'})}}>
      {children}
      <button type="button" className="mira-status-action" onClick={() => dialog.current.close()}>×</button>
    </dialog>
  </div>;
}
