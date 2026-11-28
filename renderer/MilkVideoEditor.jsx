import React,{useEffect,useRef,useState} from 'react';
import {useLocale} from './i18n';

export default function MilkVideoEditor({label,style}) {
  const {t}=useLocale();
  const player=useRef(null);
  const recording=useRef(null);
  const [url,setUrl]=useState('');
  const [duration,setDuration]=useState(0);
  const [start,setStart]=useState(0);
  const [end,setEnd]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(() => () => {
    recording.current?.cancel();
    if (url) URL.revokeObjectURL(url);
  },[url]);

  async function exportClip() {
    if (busy || !(end > start)) return;
    const video=player.current;
    if (!video || typeof MediaRecorder === 'undefined') { setError(t('milk.video.unsupported')); return; }
    setError('');
    setBusy(true);
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1280/(video.videoWidth || 1),720/(video.videoHeight || 1));
    canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
    canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
    let recorder;
    let frame;
    let stream;
    let cancelled=false;
    let abortSeek;
    const originalMuted=video.muted;
    const clear=()=> {
      cancelAnimationFrame(frame);
      video.pause();
      video.muted=originalMuted;
      stream?.getTracks().forEach(track=>track.stop());
    };
    const cancel=()=>{
      cancelled=true;
      abortSeek?.();
      if (recorder?.state === 'recording') recorder.stop();
      clear();
    };
    recording.current={cancel};
    function finish() {
      clear();
      if (!cancelled) { setBusy(false); recording.current=null; }
    }
    try {
      if (!canvas.width || !canvas.height || !canvas.getContext('2d') || !canvas.captureStream ||
          !MediaRecorder.isTypeSupported('video/webm')) throw Error(t('milk.video.unsupported'));
      video.pause();
      video.muted=true;
      if (Math.abs(video.currentTime-start) > .01) {
        await new Promise((resolve,reject) => {
          const controller=new AbortController();
          const complete=fn=>{ clearTimeout(timer); controller.abort(); abortSeek=undefined; fn(); };
          const timer=setTimeout(()=>complete(()=>reject(Error(t('milk.video.seekFailed')))),3000);
          abortSeek=()=>complete(()=>reject(Error(t('milk.video.seekFailed'))));
          video.addEventListener('seeked',()=>complete(resolve),{once:true,signal:controller.signal});
          video.currentTime=start;
        });
      }
      if (cancelled) return;
      stream=canvas.captureStream(30);
      recorder=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:2400000});
      const parts=[];
      recorder.ondataavailable=event=>{ if (event.data.size) parts.push(event.data); };
      recorder.onerror=()=>{ if (!cancelled) setError(t('milk.video.unsupported')); finish(); };
      recorder.onstop=()=>{
        if (!cancelled && parts.length) {
          const download=URL.createObjectURL(new Blob(parts,{type:'video/webm'}));
          const link=document.createElement('a');
          link.href=download;
          link.download='milk-clip.webm';
          link.click();
          setTimeout(()=>URL.revokeObjectURL(download),10000);
        }
        finish();
      };
      const context=canvas.getContext('2d');
      context.drawImage(video,0,0,canvas.width,canvas.height);
      recorder.start();
      await video.play();
      function draw() {
        if (cancelled || recorder.state !== 'recording') return;
        if (video.ended || video.currentTime >= end) { recorder.stop(); return; }
        context.drawImage(video,0,0,canvas.width,canvas.height);
        frame=requestAnimationFrame(draw);
      }
      draw();
    } catch (failure) {
      if (cancelled) return;
      setError(failure.message);
      if (recorder?.state === 'recording') {
        recorder.onstop=null;
        recorder.stop();
      }
      finish();
    }
  }
  return <section style={style} className="space-y-2 rounded-md border border-neutral-200 p-2" aria-label={label || t('milk.video.title')}>
    <label className="block">{t('milk.video.title')}
      <input type="file" accept="video/*" disabled={busy} className="block max-w-full"
        onChange={event=> {
          const file=event.target.files?.[0];
          if (!file) return;
          setError(''); setDuration(0); setStart(0); setEnd(0);
          if (!file.type.startsWith('video/')) { setError(t('milk.video.unsupported')); return; }
          setUrl(URL.createObjectURL(file));
        }} />
    </label>
    {url && <video ref={player} src={url} controls={!busy} preload="metadata" className="max-h-56 max-w-full"
      onError={()=>setError(t('milk.video.unsupported'))}
      onLoadedMetadata={()=> {
        const full=player.current.duration;
        if (!Number.isFinite(full)) return;
        setDuration(full); setEnd(Math.min(full,60));
      }} />}
    {duration > 0 && <>
      <div className="flex flex-wrap gap-2">
        <label>{t('milk.video.start')} <input type="number" step=".1" min={0} max={end} value={start} disabled={busy}
          onChange={event=>setStart(Math.max(0,Math.min(end,Number(event.target.value),duration)))} /></label>
        <label>{t('milk.video.end')} <input type="number" step=".1" min={start} max={Math.min(duration,start+60)} value={end} disabled={busy}
          onChange={event=>setEnd(Math.max(start,Math.min(duration,start+60,Number(event.target.value))))} /></label>
      </div>
      <button type="button" className="mira-status-action" disabled={busy || end <= start || end-start > 60}
        onClick={()=>void exportClip()}>{t(busy ? 'milk.video.exporting' : 'milk.video.export')}</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
