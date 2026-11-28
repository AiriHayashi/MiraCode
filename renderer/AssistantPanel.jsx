import { DiffEditor } from "@monaco-editor/react";
import { useLocale } from "./i18n";
import React, { useEffect, useRef, useState } from 'react';

export default function AssistantPanel({ name, document, onAsk, onApply, onClose, workspaceId, onWorkspaceApply, onBackgroundReply, inEditor = false, theme }) {
  const { t: uiText } = useLocale();
  const [key, setKey] = useState('');
  const [prompt, setPrompt] = useState('');
  const [includeFile, setIncludeFile] = useState(false);
  const [edit, setEdit] = useState(false);
  const [history, setHistory] = useState([]);
  const [proposal, setProposal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [allowBackground, setAllowBackground] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => {
    const task = pending.current;
    if (!task) return;
    task.detached = true;
    if (!task.allowBackground) window.mira.cancelAiTask?.(task.token)?.catch(() => {});
  }, []);
  const workspace = Boolean(onWorkspaceApply);
  const stale = proposal?.operation ? proposal.workspaceId !== workspaceId ||
    (proposal.operation.kind !== 'create' && (!document || proposal.base?.path !== document.path || proposal.base?.content !== document.content))
    : proposal && (!document || proposal.base.projectId !== document.projectId ||
    proposal.base.path !== document.path || proposal.base.content !== document.content);

  async function submit(event) {
    event.preventDefault();
    const question = prompt.trim();
    if (busy || !question || (edit && !(workspace ? workspaceId : document))) return;
    const base = (edit || includeFile) ? document : null;
    setBusy(true);
    setError('');
    setProposal(null);
    const task = {token:crypto.randomUUID(), allowBackground};
    pending.current = task;
    try {
      const reply = await onAsk({
        key, prompt: question, history: history.slice(-12).map(message => ({
          ...message, text: message.text.slice(0, 4000),
        })),
        document: base && { path: base.path, content: base.content },
        edit,
      }, {token:task.token});
      if (typeof reply?.answer !== 'string' || reply.answer.length > 32000 ||
          (reply.replacement != null && (typeof reply.replacement !== 'string' || reply.replacement.length > 32000))) {
        throw new Error(uiText("ui.4d8833a62b59"));
      }
      if (task.detached) {
        if (task.allowBackground) onBackgroundReply?.(reply.answer);
        return;
      }
      setHistory(messages => [...messages.slice(-18),
        { role: 'user', text: question }, { role: 'model', text: reply.answer },
      ]);
      setPrompt('');
      if (workspace && edit && reply.operation) {
        const operation = reply.operation;
        if (!['edit','create','trash'].includes(operation.kind) || typeof operation.path !== 'string' ||
            operation.path.length > 512 || typeof operation.content !== 'string' || operation.content.length > 32000 ||
            (operation.kind !== 'create' && operation.path !== base?.path)) throw Error(uiText("ui.026406b59028"));
        setProposal({operation, base, workspaceId});
      }
      if (edit && typeof reply.replacement === 'string' && reply.replacement !== base.content) {
        setProposal({ base, replacement: reply.replacement });
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      if (pending.current === task) pending.current = null;
      setBusy(false);
    }
  }

  async function apply() {
    setBusy(true);
    setError('');
    try {
      if (proposal.operation) {
        await onWorkspaceApply(proposal);
        setHistory(messages => [...messages, {role:'model',text:uiText("ui.af485ab070e2", [proposal.operation.path])}]);
      } else await onApply(proposal);
      setProposal(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function renderDiff(original, modified) {
    return <div className="h-40"><DiffEditor original={original} modified={modified}
      theme={theme === 'dark' ? 'vs-dark' : 'light'}
      options={{readOnly:true,contextmenu:false,renderSideBySide:false,automaticLayout:true,minimap:{enabled:false},wordWrap:'on'}} /></div>;
  }

  const inputClass = 'w-full rounded-md border border-neutral-200 bg-transparent px-2 py-1.5';
  return <section aria-label={name} className={`flex min-h-0 flex-col border-neutral-200 bg-white text-xs ${inEditor ? "flex-1" : "h-[min(410px,65vh)] shrink-0 border-t"}`}>
    <header className="mira-titlebar flex shrink-0 items-center justify-between px-3 py-2">
      <strong>{name}</strong>
      <button type="button" onClick={onClose}>{uiText("ui.f6c244f98893")}</button>
    </header>
    <div className="min-h-0 flex-1 space-y-2 overflow-auto p-3" aria-live="polite">
      {history.map((message, index) => <p key={index} className="whitespace-pre-wrap break-words rounded-md border border-neutral-200 p-2">
        <strong className="mb-1 block">{message.role === 'user' ? uiText("ui.e640f55e0224") : name}</strong>
        {message.text}
      </p>)}
      {proposal?.operation && <div className="space-y-2 rounded-md border border-neutral-200 p-2">
        <p className="break-all font-semibold">{{create:uiText("ui.89c3232e29fe"),edit:uiText("ui.11f9049ddab5"),trash:uiText("ui.93f614b58f06")}[proposal.operation.kind]} · {proposal.operation.path}</p>
        {proposal.operation.kind !== 'trash' && <details open><summary>{uiText("ui.fc54efa9eb55")}</summary>{renderDiff(proposal.operation.kind === 'create' ? '' : proposal.base?.content || '', proposal.operation.content)}</details>}
        {proposal.base && proposal.operation.kind !== 'create' && <details><summary>{uiText("ui.bf99ae2848a0")}</summary><pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all">{proposal.base.content}</pre></details>}
        {stale && <p role="alert">{uiText("ui.84941f45243b")}</p>}
        <div className="flex gap-3">
          <button type="button" disabled={busy || stale} onClick={apply} className="mira-primary rounded-md px-3 py-1.5 disabled:opacity-40">{proposal.operation.kind === 'trash' ? uiText("ui.a18084b58179") : uiText("ui.42af116349cc")}</button>
          <button type="button" disabled={busy} onClick={() => setProposal(null)}>{uiText("ui.8fbf15d93b75")}</button>
        </div>
      </div>}
      {proposal && !proposal.operation && <div className="space-y-2 rounded-md border border-neutral-200 p-2">
        <p className="break-all font-medium">{proposal.base.path}</p>
        <details open><summary>{uiText("ui.f95f0b25abb2")}</summary>{renderDiff(proposal.base.content, proposal.replacement)}</details>
        <details><summary>{uiText("ui.bf99ae2848a0")}</summary><pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all py-1">{proposal.base.content}</pre></details>
        {stale && <p role="alert">{uiText("ui.5dcde913a374")}</p>}
        <button type="button" disabled={busy || stale} onClick={apply} className="mira-primary rounded-md px-3 py-1.5 disabled:opacity-40">{uiText("ui.e448d3542b07")}</button>
      </div>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </div>
    <form onSubmit={submit} className="shrink-0 space-y-2 border-t border-neutral-200 p-3">
      <input className={inputClass} type="password" autoComplete="off" aria-label={uiText("ui.4923a7f07bab")}
        placeholder={uiText("ui.e34afec93c00")} value={key} maxLength={256} onChange={e => setKey(e.target.value)} />
      <textarea className={inputClass} aria-label={uiText("ui.94d14c42c7f3")} placeholder={uiText("ui.e57ad90a20c3")} rows={2}
        value={prompt} maxLength={4000} onChange={e => setPrompt(e.target.value)} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label><input type="checkbox" checked={includeFile || edit} disabled={!document || edit}
          onChange={e => setIncludeFile(e.target.checked)} />{uiText("ui.8945c3ce79da")}</label>
        <label><input type="checkbox" checked={edit} disabled={workspace ? !workspaceId : !document}
          onChange={e => setEdit(e.target.checked)} /> {workspace ? uiText("ui.94a20782da9c") : uiText("ui.048d061f25e2")}</label>
        <label><input type="checkbox" checked={allowBackground} disabled={busy}
          onChange={event => setAllowBackground(event.target.checked)} /> {uiText('agent.background')}</label>
        <button type="submit" disabled={busy || !prompt.trim() || (edit && !(workspace ? workspaceId : document))}
          className="mira-primary ml-auto rounded-md px-3 py-1.5 disabled:opacity-40">{busy ? uiText("ui.ff6758c17d27") : uiText("ui.a6c1ceaf4bee")}</button>
      </div>
    </form>
  </section>;
}
