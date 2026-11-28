import BrowserTab from './BrowserTab';
import React, {useEffect,useState} from 'react';
import {useLocale} from './i18n';
import ExtensionFrame from './ExtensionFrame';

export default function MiraExtensionView({id,settings,extensionId,viewId,standalone,onMove,location,locations,onOpenEditor,onClose}) {
  const {t:uiText}=useLocale();
  const [view,setView]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    let sequence=0;
    setView(null);
    setError('');
    function load(){
      const request=++sequence;
      window.mira.readExtensionView(extensionId,viewId,{}).then(next=>{
        if(live&&request===sequence){setView(next);setError('');}
      },failure=>{
        if(live&&request===sequence){setView(null);setError(failure.message);}
      });
    }
    load();
    const dispose=window.mira.onExtensionsChanged?.(load);
    return ()=>{live=false;dispose?.();};
  },[extensionId,viewId]);
  return <section id={id ? 'mira-view-' + id : undefined} tabIndex={-1} style={{backgroundColor:"var(--mira-surface)"}} aria-label={view?.title || 'Mira UI'} className={`flex min-h-0 flex-col text-sm ${standalone ? 'flex-1' : 'h-[min(360px,65vh)] border-t border-neutral-200'}`}>
    <header className="mira-titlebar flex items-center justify-between gap-2 px-3 py-2">
      <strong>{view?.title || uiText("ui.240bc666d10a")}</strong>
      <div className="flex gap-2">
        {onMove && locations.length > 1 && <select aria-label={uiText('views.location')} value={location}
          onChange={event => onMove(event.target.value)}>
          {locations.map(place => <option key={place} value={place}>{uiText('views.' + place)}</option>)}
        </select>}
        {onOpenEditor && <button type="button" onClick={onOpenEditor}>{uiText("ui.b689d63525ca")}</button>}
        {onClose && <button type="button" onClick={onClose}>{uiText("ui.f6c244f98893")}</button>}
      </div>
    </header>
    <div className={view?.browser ? "flex min-h-0 flex-1 flex-col" : "min-h-0 flex-1 overflow-auto p-3 pb-16"}>
      {error && <p role="alert">{error}</p>}
      {view?.browser ? <BrowserTab /> : view ? <ExtensionFrame document={view.webDocument} title={view.title} settings={settings} extensionId={extensionId} viewId={viewId} commands={view.commands} services={view.services} />
        : !error && <p role="status">{uiText("ui.6dc96d99ab72")}</p>}
    </div>
  </section>;
}
