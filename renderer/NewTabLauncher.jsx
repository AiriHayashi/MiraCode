import React, { useEffect, useState } from 'react';
import { ChevronRight, FileCode2, Folder, Puzzle, X } from 'lucide-react';
import miraIcon from './miracode-icon.png';
import { useLocale } from './i18n';
import './new-tab-launcher.css';

function FolderContents({projectId,path,refreshKey,term,onOpen,t}) {
  const [listing,setListing] = useState({items:[],loading:true,error:''});
  useEffect(() => {
    let live = true;
    setListing(previous=>({...previous,loading:true,error:''}));
    window.mira.readTree(projectId,path).then(items=>{
      if (live) setListing({items,loading:false,error:''});
    },error=>{
      if (live) setListing({items:[],loading:false,error:error.message});
    });
    return ()=>{live=false;};
  },[projectId,path,refreshKey]);
  if (listing.error) return <p role="alert">{listing.error}</p>;
  if (listing.loading && !listing.items.length) return <p role="status">{t('ui.6dc96d99ab72')}</p>;
  const visible=listing.items.filter(item=>item.type==='folder'||item.path.toLowerCase().includes(term));
  if (!visible.length) return <p>{t('tabs.noFiles')}</p>;
  return <ul className="mira-launch-tree">
    {visible.map(item=><li key={item.path}>
      {item.type==='folder'
        ? <FolderRow item={item} projectId={projectId} refreshKey={refreshKey} term={term} onOpen={onOpen} t={t}/>
        : <button type="button" title={item.path} className="mira-launch-row" onClick={()=>onOpen(item)}>
          <FileCode2 size={14} aria-hidden="true"/><span>{item.name}</span>
        </button>}
    </li>)}
  </ul>;
}

function FolderRow({item,...props}) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" title={item.path} className="mira-launch-row" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>
      <ChevronRight size={13} aria-hidden="true" className={open?'rotate-90':undefined}/>
      <Folder size={14} aria-hidden="true"/><span>{item.name}</span>
    </button>
    {open && <FolderContents {...props} path={item.path}/>}
  </>;
}

export default function NewTabLauncher({projectId,refreshKey,extensions,onOpenFile,onClose}) {
  const {t}=useLocale();
  const [query,setQuery]=useState('');
  const term=query.trim().toLowerCase();
  const visible=extensions.filter(extension=>extension.label.toLowerCase().includes(term));
  function run(action) { onClose(); void action(); }
  return <section className="mira-launcher mira-welcome relative min-h-0 flex-1 overflow-auto text-sm"
    aria-label={t('tabs.new')} onKeyDown={event=>{
      if(event.key==='Escape'){event.stopPropagation();onClose(true);}
    }}>
    <button type="button" className="mira-launch-close" aria-label={t('tabs.closeLauncher')} onClick={()=>onClose(true)}><X size={15}/></button>
    <div className="mira-launch-content">
    <header className="mira-launch-hero">
      <img src={miraIcon} alt="" width="48" height="48"/>
      <h1>{t('tabs.new')}</h1>
    </header>
    <div className="mira-launch-search flex gap-2">
      <input autoFocus type="search" aria-label={t('tabs.search')} placeholder={t('tabs.search')}
        className="min-w-0 flex-1 rounded-md border px-2 py-1" value={query} onChange={event=>setQuery(event.target.value)}/>

    </div>
    <div className="mira-launch-grid">
      <section className="mira-launch-card">
        <h2><Folder size={15} aria-hidden="true"/>{t('tabs.projectFiles')}</h2>
        {projectId ? <FolderContents {...{projectId,refreshKey,term,t}} path="" onOpen={file=>run(()=>onOpenFile(file))}/>
          : <p>{t('tabs.noProject')}</p>}
      </section>
      <section className="mira-launch-card">
        <h2><Puzzle size={15} aria-hidden="true"/>{t('tabs.extensions')}</h2>
        {!visible.length && <p>{t('tabs.noExtensions')}</p>}
        <div className="mira-launch-apps">
          {visible.map(extension=>extension.run
            ? <button type="button" className="mira-launch-app" key={extension.id} onClick={()=>run(extension.run)}>
              <Puzzle size={17} aria-hidden="true"/><span>{extension.label}</span>
            </button>
            : <div className="mira-launch-app" key={extension.id}><Puzzle size={17} aria-hidden="true"/><span>{extension.label}</span></div>)}
        </div>
      </section>
    </div>
    </div>
  </section>;
}
