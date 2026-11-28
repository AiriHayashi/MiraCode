import React from 'react';

export default function MilkPropertyEditor({ record, label, style, busy, onChange }) {
  const properties = Object.entries(record);
  return <fieldset style={style} disabled={busy} className="min-w-0 space-y-2 rounded-md border border-neutral-300 p-2">
    <legend className="px-1">{label || 'プロパティ'}</legend>
    {properties.map(([name,value]) => <label key={name} className="grid grid-cols-2 items-center gap-2">
      <span className="truncate" title={name}>{name}</span>
      {typeof value === 'boolean' ? <input type="checkbox" checked={value} onChange={event=>onChange(name,event.target.checked)} />
        : typeof value === 'string' || typeof value === 'number' ? <input
          key={JSON.stringify(value)} type={typeof value === 'number' ? 'number' : 'text'} step="any" maxLength={1024}
          defaultValue={value} className="min-w-0 rounded border border-neutral-300 px-1"
          onKeyDown={event=>{ if (event.key === 'Enter') event.currentTarget.blur(); }}
          onBlur={event=>{
            const input=event.currentTarget;
            const next=typeof value === 'number' ? input.valueAsNumber : input.value;
            if (typeof next === 'number' && !Number.isFinite(next)) { input.value=String(value); return; }
            if (next !== value) onChange(name,next);
          }} />
        : <output className="truncate text-xs">{JSON.stringify(value)}</output>}
    </label>)}
  </fieldset>;
}
