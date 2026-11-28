import React from 'react';

export default function SettingsLayout({className,label,tab,tabs,onSelect,translate,slots,editable}) {
  const appearance=['theme','opacity','colors','editor-colors-title','editor-colors','syntax-title','syntax','editor-numbers','editor-font','editor-toggles','appearance-hint'];
  return <section className={className} style={{padding:12}} aria-label={label}>
    <div className="mira-settings-heading mb-3 flex items-center gap-1.5">
      <strong className="flex items-center gap-2 text-[12px]">{slots.title}</strong>
      <div className="ml-auto flex items-center gap-1.5">{slots['window-actions']}</div>
    </div>
    <div className="mira-settings-tabs mb-3 flex flex-wrap gap-1.5 pb-2">
      {tabs.map(id=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>onSelect(id)}
        className={`rounded-md px-3 py-1.5 ${tab===id?'bg-neutral-100 font-semibold':''}`}>
        {translate(id==='language'?'settings.language.tab':'settings.'+id)}
      </button>)}
    </div>
    {tab==='appearance' ? <fieldset disabled={!editable} className="space-y-3">
      {appearance.map(id=>id.endsWith('-title') ? <strong key={id} className="block border-t border-neutral-200 pt-2">{slots[id]}</strong>
        : id==='appearance-hint' ? <p key={id} className="text-neutral-400">{slots[id]}</p>
        : <div key={id} className={['colors','editor-colors','syntax'].includes(id)?'grid grid-cols-2 gap-1.5':undefined}>{slots[id]}</div>)}
    </fieldset> : slots[tab]}
    {slots.status && <p role="status" className="mt-3 text-neutral-500">{slots.status}</p>}
  </section>;
}
