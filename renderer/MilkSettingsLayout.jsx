import React from 'react';
import { parseMilkView } from '../shared/milkView.mjs';
import markup from './settings.sway?raw';

const {tree,styles} = parseMilkView(markup);

export default function MilkSettingsLayout({ className, label, tab, tabs, onSelect, translate, slots, editable }) {
  function render(node, index) {
    const { tag, attrs, children } = node;
    const { id } = attrs;
    const style = node.style ? {...styles[attrs.class], ...node.style} : styles[attrs.class];
    if (tag === 'MiraView') return <section className={className} style={style} aria-label={label}
      data-milk-view="settings">{children.map(render)}</section>;
    if (tag === 'Button') {
      if (!tabs.includes(id)) return null;
      return <button key={id} type="button" aria-pressed={tab === id} onClick={() => onSelect(id)}
        className={`rounded-md px-3 py-1.5 ${tab === id ? 'bg-neutral-100 font-semibold' : ''}`}>
        {translate(id === 'language' ? 'settings.language.tab' : 'settings.' + id)}</button>;
    }
    if (tag === 'Stack') {
      if (tab !== id || !tabs.includes(id)) return null;
      if (id === 'appearance') return <fieldset key={id} disabled={!editable} className="space-y-3">{children.map(render)}</fieldset>;
      return <React.Fragment key={id}>{slots[id]}</React.Fragment>;
    }
    if (tag === 'Row') {
      const rowClass = id === 'navigation' ? 'mira-settings-tabs mb-3 pb-2'
        : id === 'window-actions' ? 'ml-auto' : 'mira-settings-heading mb-3';
      return <div key={index} className={rowClass} style={style}>{slots[id] ?? children.map(render)}</div>;
    }
    if (tag === 'Heading') return <strong key={id} className={id === 'title' ? 'flex items-center gap-2 text-[12px]'
      : 'block border-t border-neutral-200 pt-2'}>{slots[id]}</strong>;
    if (tag === 'Caption') {
      if (!slots[id]) return null;
      return <p key={id} role={id === 'status' ? 'status' : undefined}
        className={id === 'status' ? 'mt-3 text-neutral-500' : 'text-neutral-400'}>{slots[id]}</p>;
    }
    return <div key={id} style={style}>{slots[id]}</div>;
  }
  return render(tree, 0);
}
