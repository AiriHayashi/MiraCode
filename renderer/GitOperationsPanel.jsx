import React, { useEffect, useState } from 'react';
import { useLocale } from './i18n';

export default function GitOperationsPanel({ projectId, branch, onOperation, onRefresh }) {
  const { t } = useLocale();
  const [info, setInfo] = useState(null);
  const [newBranch, setNewBranch] = useState('');
  const [target, setTarget] = useState('');
  const [stash, setStash] = useState('');
  const [label, setLabel] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function reload() {
    try { setInfo(await window.mira.gitOperations(projectId)); }
    catch (error) { setMessage(error.message); }
  }
  useEffect(() => { void reload(); }, [projectId]);

  async function run(operation, value) {
    if (['rebase', 'abort'].includes(operation) && !window.confirm(t('git.operationConfirm', [t('git.' + operation)]))) return;
    setBusy(true);
    setMessage('');
    try {
      const execute = () => window.mira.gitOperate(projectId, operation, value);
      const result = !['fetch', 'createBranch'].includes(operation) && onOperation ? await onOperation(execute) : await execute();
      if (operation === 'createBranch') { setTarget(value); setNewBranch(''); }
      setMessage(result || t('git.operationComplete'));
    } catch (error) {
      setMessage(error.message);
    } finally {
      await Promise.all([reload(), onRefresh()]);
      setBusy(false);
    }
  }

  return <section className="min-h-0 flex-1 overflow-auto p-3 pb-16 text-xs" aria-label={t('git.operations')}>
    <fieldset disabled={busy || !info} className="space-y-3">
      <button className="mira-status-action" type="button" onClick={() => run('fetch')}>{t('git.fetch')}</button>
      {info?.rebasing ? <div className="flex flex-wrap gap-2">
        {['continue', 'abort'].map(action => <button key={action} type="button"
          onClick={() => run(action)} className="mira-status-action">{t('git.' + action)}</button>)}
      </div> : <>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label={t('git.newBranchName')} placeholder={t('git.newBranchName')} maxLength={200}
            className="min-w-0 flex-1 rounded border border-neutral-200 px-2 py-1" value={newBranch}
            onChange={event => setNewBranch(event.target.value)} />
          <button className="mira-status-action" type="button" disabled={!newBranch.trim()}
            onClick={() => run('createBranch', newBranch.trim())}>{t('git.createBranch')}</button>
        </div>
        <label className="block">{t('git.localBranch')}
          <select className="ml-2 max-w-[65%]" value={target} onChange={event => setTarget(event.target.value)}>
            <option value="">{t('git.chooseBranch')}</option>
            {info?.branches.filter(item => item !== branch).map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          {['switch', 'rebase'].map(action => <button key={action} type="button" disabled={!info?.branches.includes(target) || target === branch}
            onClick={() => run(action, target)} className="mira-status-action">{t('git.' + action)}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label={t('git.stashLabel')} placeholder={t('git.stashLabel')} maxLength={200}
            className="min-w-0 flex-1 rounded border border-neutral-200 px-2 py-1" value={label} onChange={event => setLabel(event.target.value)} />
          <button className="mira-status-action" type="button" onClick={() => run('stash', label)}>{t('git.stash')}</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Stash" className="max-w-[65%]" value={stash} onChange={event => setStash(event.target.value)}>
            <option value="">{t('git.chooseStash')}</option>
            {info?.stashes.map(item => <option key={item.ref} value={item.id}>{item.ref} · {item.label}</option>)}
          </select>
          <button className="mira-status-action" disabled={!info?.stashes.some(item => item.id === stash)} type="button"
            onClick={() => run('apply', stash)}>{t('git.apply')}</button>
        </div>
      </>}
    </fieldset>
    {message && <p className="mt-2 whitespace-pre-wrap break-words" role="status">{message}</p>}
  </section>;
}
