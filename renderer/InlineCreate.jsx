import React, { useRef, useState } from 'react';

export default function InlineCreate({label,onSubmit,onCancel}) {
  const [name,setName]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const submitting=useRef(false);
  async function submit(event) {
    event.preventDefault();
    if(submitting.current || !name.trim()) return;
    submitting.current=true;
    setBusy(true);
    setError('');
    try { await onSubmit(name); }
    catch(failure) { setError(failure.message); }
    finally { submitting.current=false;setBusy(false); }
  }
  return <form onSubmit={submit} className="mira-inline-create px-2 py-1 text-[11px]" onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!submitting.current)onCancel();}
  }}>
    <div className="flex items-center gap-1">
      <input autoFocus value={name} onChange={event=>setName(event.target.value)} disabled={busy}
        aria-label={label} placeholder={label} aria-invalid={Boolean(error)} className="mira-detail-field min-w-0 flex-1 rounded border px-1" />
      <button className="mira-inline-confirm" type="submit" disabled={busy || !name.trim()}>作成</button>
      <button className="mira-inline-cancel" type="button" disabled={busy} onClick={onCancel}>取消</button>
    </div>
    {error && <p role="alert" className="break-words text-red-600">{error}</p>}
  </form>;
}
