import {browserAddress} from '../shared/browserAddress.mjs';
import React, {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,RotateCw} from 'lucide-react';

export default function BrowserTab() {
  const guest = useRef(null);
  const [address,setAddress] = useState('');
  const [initial,setInitial] = useState(null);
  const [status,setStatus] = useState('');
  const [history,setHistory] = useState({back:false,forward:false,ready:false});
  useEffect(()=>{
    const view=guest.current;
    if (!view) return;
    function update(event) {
      if (event.isMainFrame === false) return;
      const url=event.url || view.getURL();
      if (event.type === 'dom-ready') setStatus('');
      if (url) setAddress(url);
      setHistory({back:view.canGoBack(),forward:view.canGoForward(),ready:true});
    }
    function fail(event) {
      if (event.isMainFrame === false || event.errorCode === -3) return;
      setStatus(event.errorCode === -102
        ? '接続できません。開発サーバーが起動しているか、URLとポートを確認してください。'
        : 'ページを開けませんでした。'+event.errorDescription);
    }

    const events={'dom-ready':update,'did-navigate':update,'did-navigate-in-page':update,'did-fail-load':fail};
    for (const [name,fn] of Object.entries(events)) view.addEventListener(name,fn);
    return ()=>{for(const [name,fn] of Object.entries(events)) view.removeEventListener(name,fn);};
  },[initial]);

  function open(event) {
    event.preventDefault();
    try {
      const url=browserAddress(address);
      setAddress(url.href);
      setStatus('');
      if (!history.ready || !guest.current) setInitial(previous=>({url:url.href,key:(previous?.key ?? 0)+1}));
      else guest.current.loadURL(url.href).catch(error=>{
        if (error.message.includes('ERR_ABORTED')) return;
        if (!error.message.includes('ERR_CONNECTION_REFUSED')) setStatus('ページを開けませんでした。');
      });
    } catch { setStatus('HTTPまたはHTTPSのURLを入力してください。'); }
  }
  return <div className="flex min-h-0 flex-1 flex-col">
    <form onSubmit={open} className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
      <button type="button" aria-label="戻る" disabled={!history.back} onClick={()=>guest.current.goBack()}><ArrowLeft size={15}/></button>
      <button type="button" aria-label="進む" disabled={!history.forward} onClick={()=>guest.current.goForward()}><ArrowRight size={15}/></button>
      <button type="button" aria-label="再読み込み" disabled={!history.ready} onClick={()=>guest.current.reload()}><RotateCw size={14}/></button>
      <input autoFocus required type="text" aria-label="サイトのURL" placeholder="localhost:3000 または https://example.com" value={address}
        onChange={event=>setAddress(event.target.value)} className="mira-detail-field min-w-0 flex-1 rounded-md border px-2 py-1"/>
      <button type="submit" className="mira-status-action px-2">開く</button>
    </form>
    {status && <p role="alert" className="px-3 py-2">{status}</p>}
    {initial && <webview key={initial.key} ref={guest} src={initial.url} partition="mira-browser"
      style={{display:'flex',flex:'1 1 0',minHeight:0}} aria-label="ウェブページ"/>}
  </div>;
}
