import React, { useEffect, useState } from 'react';
import { useLocale } from './i18n';

export default function LocalIntegrationSettings() {
  const { t } = useLocale();
  const [state,setState] = useState(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  useEffect(() => {
    let live = true;
    window.mira.localIntegrationStatus().then(value => { if (live) setState(value); })
      .catch(error => { if (live) setMessage(error.message); });
    return () => { live = false; };
  }, []);
  async function change(enabled, rotate) {
    setBusy(true);
    setMessage('');
    try { setState(await window.mira.changeLocalIntegration(enabled,rotate)); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <p>{t('integration.description')}</p>
    {state && <button type="button" className="mira-status-action" disabled={busy}
      onClick={() => change(!state.enabled)}>{t(state.enabled ? 'integration.disable' : 'integration.enable')}</button>}
    {state?.enabled && <>
      <label className="block">{t('integration.address')}<input className="mt-1 block w-full font-mono" value={state.url} readOnly /></label>
      <label className="block">{t('integration.token')}<input className="mt-1 block w-full" type="password" value={state.token} readOnly /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="mira-status-action" onClick={async () => {
          try { await navigator.clipboard.writeText(state.token); setMessage(t('integration.copied')); }
          catch (error) { setMessage(error.message); }
        }}>{t('integration.copy')}</button>
        <button type="button" className="mira-status-action" disabled={busy} onClick={() => change(true,true)}>{t('integration.rotate')}</button>
      </div>
    </>}
    {message && <p role="status">{message}</p>}
  </div>;
}
