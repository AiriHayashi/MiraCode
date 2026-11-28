import { useLocale } from "./i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import GitOperationsPanel from './GitOperationsPanel';
import GitCommitGraph from './GitCommitGraph';
import GitConflictEditor from './GitConflictEditor';
import { ShellView } from './TerminalPanel';
import { GitBranch, RefreshCw, X, Plus, Minus, FileCode2 } from 'lucide-react';

export default function GitPanel({ inEditor = false, onOpenFile, resolveConflict, onWorktreeOperation, headerAction, projectId, onClose, settings, accountOnly = false }) {
  const { t: uiText } = useLocale();
  const [account, setAccount] = useState(null);
  const [connecting, setConnecting] = useState(false);
  async function refreshAccount() {
    try {
      setAccount(await window.mira.githubAccount());
    } catch {
      setAccount({ status: 'unavailable' });
    }
  }
  useEffect(() => { refreshAccount(); }, []);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const diffRequest = useRef(0);
  const [diff, setDiff] = useState('');
  const [remote, setRemote] = useState('');
  const [remoteDraft, setRemoteDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState('changes');
  const [graph, setGraph] = useState([]);
  const [worktrees, setWorktrees] = useState([]);
  const [newBranch, setNewBranch] = useState('');
  const [lineDiff, setLineDiff] = useState(null);
  const [markedLines, setMarkedLines] = useState([]);
  const [conflict, setConflict] = useState(null);

  useEffect(() => {
    if (!projectId || !status?.initialized || !['graph', 'worktrees'].includes(view)) return;
    let live = true;
    const load = view === 'graph' ? window.mira.gitGraph : window.mira.gitWorktrees;
    const update = view === 'graph' ? setGraph : setWorktrees;
    load(projectId).then(items => { if (live) update(items); })
      .catch(failure => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [projectId, status?.initialized, view]);

  const refresh = useCallback(async () => {
    if (!projectId) { setStatus(null); return; }
    try { const next = await window.mira.gitStatus(projectId); setStatus(next); if (next.initialized) { const url = await window.mira.gitRemote(projectId); setRemote(url); setRemoteDraft(prev => prev || url); } }
    catch (err) { setError(err.message); }
  }, [projectId]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!projectId) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [projectId, refresh]);

  const perform = async (fn) => {
    setBusy(true); setError('');
    try { const result = await fn(); if (typeof result === 'string') setNotice(result); await refresh(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const showDiff = async (file, staged) => {
    const request = ++diffRequest.current;
    setSelected({ file, staged });
    setDiff(uiText("ui.6dc96d99ab72"));
    setLineDiff(null); setMarkedLines([]); setConflict(null);
    try {
      const entry = status?.files.find(item => item.path === file);
      const conflicted = entry && /^(DD|AU|UD|UA|DU|AA|UU)$/.test(entry.index + entry.worktree);
      if (!staged && conflicted && resolveConflict) {
        const value = await window.mira.gitConflict(projectId, file);
        if (request === diffRequest.current) setConflict(value);
        return;
      }
      const partial = !staged && !conflicted && entry && !entry.untracked && entry.worktree === 'M'
        ? await window.mira.gitLineDiff(projectId, file) : null;
      const result = partial?.diff ?? await window.mira.gitDiff(projectId, file, staged);
      if (request !== diffRequest.current) return;
      setLineDiff(result?.length <= 250000 ? partial : null);
      setDiff(result?.length > 250000 ? result.slice(0, 250000) + '\n…差分の先頭のみ表示しています' : result || uiText("ui.87014627c915"));
    } catch (err) { if (request === diffRequest.current) setDiff(err.message); }
  };

  const diffLines = diff.split('\n');
  const firstHunk = diffLines.findIndex(line => line.startsWith('@@ '));
  const selectableDiff = lineDiff && firstHunk >= 0 &&
    !lineDiff.diff.includes('\\ No newline at end of file') &&
    /^--- (?:a\/|"a\/)/m.test(diff) && /^\+\+\+ (?:b\/|"b\/)/m.test(diff);
  const staged = status?.files?.filter(f => f.index !== ' ' && f.index !== '?') || [];
  const unstaged = status?.files?.filter(f => f.worktree !== ' ' || f.untracked) || [];
  const actionClass = 'rounded-md px-2 py-1 text-[11px] text-neutral-600 hover:bg-neutral-100 disabled:opacity-40';

  return (
    <section className={`mira-git flex min-h-0 flex-col border-neutral-200 bg-white text-neutral-700 ${inEditor ? "mira-git-editor-panel flex-1" : "h-[300px] shrink-0 border-t"}`} aria-label={accountOnly ? uiText("ui.d7fc95247813") : uiText("ui.6ff63190727b")}>
      {!accountOnly && <header className="mira-git-heading flex h-9 shrink-0 items-center gap-2 border-b border-neutral-100 px-3">
        <GitBranch size={15} aria-hidden="true"/><span className="font-semibold">{uiText("ui.b949c922b6ef")}</span>
        <span className="mira-git-branch min-w-0 truncate">{status?.initialized ? status.branch || 'HEAD' : uiText("ui.aadc4b402151")}</span>
        <button className={actionClass + " ml-auto"} onClick={() => { refresh(); refreshAccount(); }} title={uiText("ui.3055a035f0eb")} aria-label={uiText("ui.6b5ce2661ecc")}><RefreshCw size={13}/></button>
      {headerAction}
        <button className={actionClass} onClick={onClose} title={uiText("ui.f6c244f98893")} aria-label={uiText("ui.fe4084fb6597")}><X size={13}/></button>
      </header>}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-neutral-100 px-3 py-1.5 text-[11px]">
        <div className="min-w-0">
          <span className="font-semibold">{uiText("ui.f911e414cf6b")}</span>
          <span className="ml-2 text-neutral-500" role="status">
            {account?.status === 'connected' ? `@${account.login}`
              : account?.status === 'missing' ? uiText("ui.3e5512217dc0")
              : account?.status === 'unavailable' ? uiText("ui.dd23746a004c")
              : account ? uiText("ui.cda68e1527d3") : uiText("ui.00643977637c")}
          </span>
        </div>
        {account?.status === 'missing' ? <code className="text-[10px]">brew install gh</code>
          : account?.status === 'signed-out' && !connecting && <button type="button" className="mira-primary rounded-md px-2.5 py-1" onClick={() => setConnecting(true)}>{uiText("ui.2f7bd72b0b17")}</button>}
        {connecting && <button type="button" className={actionClass} onClick={() => { setConnecting(false); refreshAccount(); }}>{uiText("ui.0d8b7312e637")}</button>}
      </div>
      {connecting ? <>
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
          <p className="text-neutral-500">{uiText("ui.672796dc6eb6")}</p>
          <button type="button" className={actionClass} onClick={() => window.mira.githubOpenDevicePage().catch(error => setError(error.message))}>{uiText("ui.fe0db52426ef")}</button>
        </div>
        <ShellView visible github theme={{
          background: settings.colors.surface, foreground: settings.colors.text,
          cursor: settings.colors.accent, selectionBackground: settings.colors.selection,
          ...settings.terminal,
        }} onStatusChange={result => {
          if (result === 'ok') {
            setConnecting(false);
            refreshAccount();
          }
        }} />
      </> : accountOnly ? <button type="button" className={actionClass + " self-start m-2"} onClick={refreshAccount}>{uiText("ui.7ae115db147a")}</button> : !projectId ? <p className="p-3 text-[11px] text-neutral-400">{uiText("ui.c9447a1cd0ff")}</p> :
      !status ? <p className="p-3 text-[11px] text-neutral-400">{uiText("ui.285391cfa3db")}</p> :
      !status.initialized ? (
        <div className="p-3 text-[11px]">{uiText("ui.554678b46f3e")}<button className="ml-2 rounded-md bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-40" disabled={busy} onClick={() => perform(() => window.mira.gitInit(projectId))}>{uiText("ui.9a7b04b612f1")}</button>
        </div>
      ) : <>
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-neutral-100 px-3 py-1">
          <input value={remoteDraft} onChange={e => setRemoteDraft(e.target.value)} placeholder={uiText("ui.bc40893b43be")} aria-label={uiText("ui.d639595be94b")} className="min-w-[100px] flex-1 rounded-md border border-neutral-200 bg-transparent px-2 py-1 text-[10px] outline-none" />
          <button className={actionClass} disabled={busy || !remoteDraft.trim()} onClick={() => perform(() => window.mira.gitSetRemote(projectId, remoteDraft.trim()))}>{uiText("ui.a3030bf8f16d")}</button>
          <button className={actionClass} disabled={busy || !remote} onClick={() => perform(() => window.mira.gitPush(projectId))}>{uiText("ui.731ce7ed8089")}</button>
          <button className={actionClass} disabled={busy || !remote} onClick={() => perform(() => window.mira.gitPull(projectId))}>{uiText("ui.b66d044181a0")}</button>
        </div>
        <div className="flex items-center gap-2 border-b border-neutral-100 px-3 py-2">
          <input className="min-w-0 flex-1 rounded-md border border-neutral-200 px-2 py-1 text-[11px] outline-none focus:border-neutral-400" value={message} onChange={e => setMessage(e.target.value)} placeholder={uiText("ui.89bdbb1f0f8d")} aria-label={uiText("ui.89bdbb1f0f8d")} />
          <button className="rounded-md bg-neutral-900 px-3 py-1 text-[11px] text-white disabled:opacity-40" disabled={busy || !message.trim() || staged.length === 0} onClick={() => perform(async () => { await window.mira.gitCommit(projectId, message); setMessage(''); })}>{uiText("ui.82a9c46ffa47")}</button>
        </div>
        <div className="mira-git-tabs flex shrink-0 gap-1 border-b border-neutral-200 px-2 py-1">
          {[['changes', uiText("ui.856252cfcbd3")], ['graph', uiText("ui.5dd1321cbd49")], ['worktrees', 'Worktree'], ['operations', uiText('git.operations')]].map(([key, label]) =>
            <button key={key} type="button" className="mira-status-action" aria-pressed={view === key}
              onClick={() => { setError(''); setView(key); }}>{label}</button>)}
        </div>
        {view === 'operations' && <GitOperationsPanel projectId={projectId} branch={status.branch}
          onOperation={onWorktreeOperation} onRefresh={refresh} />}
        {view === 'graph' && <div className="min-h-0 flex-1 overflow-auto px-2 text-xs"><GitCommitGraph commits={graph} /></div>}
        {view === 'worktrees' && <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 text-xs">
          <form className="flex gap-2 py-2" onSubmit={event => {
            event.preventDefault();
            perform(async () => {
              await window.mira.gitWorktreeAdd(projectId, newBranch.trim());
              setWorktrees(await window.mira.gitWorktrees(projectId));
            });
          }}>
            <input aria-label={uiText("ui.d00da4362f6b")} placeholder={uiText("ui.d00da4362f6b")} value={newBranch}
              onChange={event => setNewBranch(event.target.value)} className="min-w-0 flex-1 rounded border border-neutral-200 px-2" />
            <button className="mira-status-action" disabled={busy || !newBranch.trim()}>{uiText("ui.900f8294213e")}</button>
          </form>
          <ul>{worktrees.map((tree, index) => <li key={tree.directory} className="flex items-center gap-1 border-t border-neutral-200 py-1">
            <div className="min-w-0 flex-1"><strong>{tree.branch || 'detached HEAD'}{tree.locked ? uiText("ui.38913a7ffb6d") : ''}</strong>
              <p className="truncate" title={tree.directory}>{tree.directory}</p></div>
            <button className="mira-status-action" disabled={busy || tree.bare || tree.prunable} type="button"
              onClick={() => perform(() => window.mira.gitWorktreeOpen(projectId, tree.directory))}>{uiText("ui.3aa692fcaae4")}</button>
            {index > 0 && <button className="mira-status-action" type="button" disabled={busy || tree.locked || tree.prunable}
              onClick={() => perform(async () => {
                await window.mira.gitWorktreeRemove(projectId, tree.directory);
                setWorktrees(await window.mira.gitWorktrees(projectId));
              })}>{uiText("ui.e9653dc3edcb")}</button>}
          </li>)}</ul>
        </div>}
        {view === 'changes' && <div className="mira-git-changes flex min-h-0 flex-1 gap-2 overflow-hidden px-2 py-1">
          <div className="mira-git-files w-[45%] min-w-0 overflow-auto border-r border-neutral-100 pr-2">
            <p className="px-2 py-1 text-[10px] font-semibold text-neutral-400">{uiText("ui.c8e37c7a4bef")}{unstaged.length})</p>
            {unstaged.map(file => <div key={`u:${file.path}`} className="flex items-center gap-1 rounded-md hover:bg-neutral-50">
              <button className="min-w-0 flex-1 truncate px-2 py-1 text-left text-[11px]" title={file.path} aria-pressed={selected?.file === file.path && !selected.staged} onClick={() => showDiff(file.path, false)}><span className="mira-git-badge">{file.untracked ? '?' : file.worktree}</span> {file.path}</button>
              <button className={actionClass} title={uiText("ui.0af58228c22b")} disabled={busy} onClick={() => perform(() => window.mira.gitStage(projectId, [file.path]))}><Plus size={12}/></button>
            </div>)}
            <p className="mt-2 px-2 py-1 text-[10px] font-semibold text-neutral-400">{uiText("ui.573a9abc0021")}{staged.length})</p>
            {staged.map(file => <div key={`s:${file.path}`} className="flex items-center gap-1 rounded-md hover:bg-neutral-50">
              <button className="min-w-0 flex-1 truncate px-2 py-1 text-left text-[11px]" title={file.path} aria-pressed={selected?.file === file.path && selected.staged} onClick={() => showDiff(file.path, true)}><span className="mira-git-badge">{file.index}</span> {file.path}</button>
              <button className={actionClass} title={uiText("ui.2db1b9f27255")} disabled={busy} onClick={() => perform(() => window.mira.gitUnstage(projectId, [file.path]))}><Minus size={12}/></button>
            </div>)}
            {!status.files.length && <p className="px-2 text-[10px] text-neutral-400">{uiText("ui.ac4a64f35ad1")}</p>}
          </div>
          <div className="min-w-0 flex-1 overflow-auto">
            <header className="mira-git-diff-title flex items-center gap-2 px-2 py-1">
              <strong className="min-w-0 flex-1 truncate" title={selected?.file}>
                {selected ? selected.file : uiText("ui.4216a344f48e")}
              </strong>
              {selected && <span className="mira-git-branch">{selected.staged ? uiText("ui.e65ea504550e") : uiText("ui.15d33f5033ce")}</span>}
              {selected && onOpenFile && !status.files.some(item => item.path === selected.file && item.worktree === 'D') &&
                <button type="button" className="mira-status-action" title={uiText("git.open.file")}
                  aria-label={uiText("git.open.file")} onClick={() => onOpenFile(selected.file)}><FileCode2 size={15} /></button>}
            </header>
            {conflict ? <GitConflictEditor key={`${selected.file}:${conflict.fingerprint}`} conflict={conflict} busy={busy}
              onSave={text => perform(async () => {
                await resolveConflict(selected.file, conflict.fingerprint, text);
                await showDiff(selected.file, true);
              })} /> : <>
              {lineDiff && markedLines.length > 0 && <button type="button" className="mira-status-action" disabled={busy}
                onClick={() => perform(async () => {
                  await window.mira.gitStageLines(projectId, selected.file, lineDiff.fingerprint, markedLines);
                  await showDiff(selected.file, false);
                })}>{uiText("ui.4f1ac1f905d7")}{markedLines.length}{uiText("ui.1fb2a48d523e")}</button>}
              <pre className="whitespace-pre-wrap break-all px-2 font-mono text-[10px] leading-4 text-neutral-700">{diff ? diffLines.map((line, index) => {
                const type = line.startsWith('@@') ? 'range' : /^\+(?!\+\+)/.test(line) ? 'added'
                  : /^-(?!--)/.test(line) ? 'removed' : '';
                const selectable = selectableDiff && index > firstHunk && /^[+-]/.test(line);
                return selectable ? <label key={index} className="flex items-center gap-1" data-diff={line[0] === '+' ? 'added' : 'removed'}>
                  <input type="checkbox" aria-label={uiText("ui.83cee9eb1721", [index + 1])} disabled={busy} checked={markedLines.includes(index)}
                    onChange={event => { const checked = event.target.checked; setMarkedLines(values =>
                      checked ? [...values, index] : values.filter(value => value !== index)); }} />
                  <span>{line}</span>
                </label> : <span key={index} data-diff={type}>{line || ' '}</span>;
              }) : uiText("ui.5398b799934a")}</pre>
            </>}
          </div>
        </div>}
      </>}
      {notice && <p className="shrink-0 truncate border-t border-neutral-100 px-3 py-1 text-[10px] text-neutral-500" title={notice}>{notice}</p>}
      {error && <p className="shrink-0 border-t border-red-100 px-3 py-1 text-[10px] text-red-600" role="alert">{error}</p>}
    </section>
  );
}
