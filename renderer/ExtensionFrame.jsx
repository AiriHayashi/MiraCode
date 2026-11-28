import React, { useEffect, useRef } from 'react';

export default function ExtensionFrame({ document, title, style, settings, extensionId, viewId, commands, services }) {
  const frame = useRef(null);
  const colors = settings?.colors;
  const theme = settings?.theme;

  function sendTheme() {
    if (colors) frame.current?.contentWindow?.postMessage({
      type:'mira-tool-theme', theme, colors,
    }, '*');
  }
  useEffect(sendTheme,[colors,theme]);

  useEffect(()=>{
    if (!commands?.length && !services?.length) return;
    let live=true;
    let pending=0;
    async function receive(event) {
      const source=frame.current?.contentWindow;
      const message=event.data;
      if (!source || event.source!==source || event.origin!=='null' ||
          message?.type!=='mira:view-call' || !Number.isSafeInteger(message.id) ||
          !['command','service'].includes(message.kind)) return;
      const allowed=message.kind==='command' ? commands : services;
      const reply={type:'mira:view-result',id:message.id};
      if (!allowed?.includes(message.target) || pending>=8) {
        source.postMessage({...reply,error:'API call not allowed'},'*');
        return;
      }
      pending++;
      try {
        reply.result=await window.mira.callExtensionView(extensionId,viewId,message.kind,message.target,message.input);
      } catch(error) { reply.error=error.message; }
      finally { pending--; }
      if (live && frame.current?.contentWindow===source) source.postMessage(reply,'*');
    }
    window.addEventListener('message',receive);
    return ()=>{live=false;window.removeEventListener('message',receive);};
  },[extensionId,viewId,commands,services]);

  const policy = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src https: data: blob:; media-src blob: data:; font-src data: blob:; frame-src about:; base-uri 'none'; form-action 'none'";
  const source = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + document.replace(/^\s*<!doctype html>/i,'');
  return <iframe ref={frame} onLoad={sendTheme} title={title}
    sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer"
    srcDoc={source} className="block h-[72vh] min-h-[420px] w-full rounded-lg border-0"
    style={style} />;
}
