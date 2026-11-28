import React, { useEffect, useRef } from 'react';

export default function MilkToolFrame({ document, title, style, settings, restrictNetwork = false }) {
  const frame = useRef(null);
  const colors = settings?.colors;
  const theme = settings?.theme;

  function sendTheme() {
    if (colors) frame.current?.contentWindow?.postMessage({
      type:'mira-tool-theme', theme, colors,
    }, '*');
  }
  useEffect(sendTheme,[colors,theme]);

  const policy = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src https: data: blob:; media-src blob: data:; font-src data: blob:; frame-src about:; base-uri 'none'; form-action 'none'";
  const source = restrictNetwork
    ? '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + document.replace(/^\s*<!doctype html>/i,'')
    : document;
  return <iframe ref={frame} onLoad={sendTheme} title={title}
    sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer"
    srcDoc={source} className="block h-[72vh] min-h-[420px] w-full rounded-lg border-0"
    style={style} />;
}
