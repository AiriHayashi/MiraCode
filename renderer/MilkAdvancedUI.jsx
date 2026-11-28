import React, {useEffect,useRef,useState} from 'react';

const number = (value,fallback=0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value,min,max) => Math.min(max,Math.max(min,value));

export function MilkCanvas({nodes,label,style}) {
  const canvas = useRef(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0,0,400,240);
    for (const {tag,attrs} of nodes) {
      context.beginPath();
      if (tag === 'Rectangle') context.rect(number(attrs.x),number(attrs.y),number(attrs.width),number(attrs.height));
      if (tag === 'Circle') context.arc(number(attrs.cx),number(attrs.cy),Math.max(0,number(attrs.r)),0,Math.PI*2);
      if (tag === 'Line') { context.moveTo(number(attrs.x1),number(attrs.y1)); context.lineTo(number(attrs.x2),number(attrs.y2)); }
      if (tag === 'Ellipse') context.ellipse(number(attrs.cx),number(attrs.cy),number(attrs.rx),number(attrs.ry),0,0,Math.PI*2);
      if (tag === 'Polygon') {
        const points=attrs.points?.trim().split(/[ ,]+/).map(Number) ?? [];
        if (points.length % 2 || points.length < 6) continue;
        context.moveTo(points[0],points[1]);
        for(let i=2;i<points.length;i+=2) context.lineTo(points[i],points[i+1]);
        context.closePath();
      }
      const path=tag === 'Path' ? new Path2D(attrs.d || '') : null;
      if (attrs.fill && attrs.fill !== 'none' && tag !== 'Line') { context.fillStyle=attrs.fill; if (path) context.fill(path); else context.fill(); }
      if (attrs.stroke !== 'none' && (attrs.stroke || tag === 'Line')) { context.strokeStyle=attrs.stroke || '#64748b'; if (path) context.stroke(path); else context.stroke(); }
    }
  },[nodes]);
  return <canvas ref={canvas} role="img" aria-label={label || 'Canvas'} width={400} height={240}
    className="max-w-full rounded-md border border-neutral-200" style={style} />;
}

export function MilkViewport({nodes,label,style}) {
  const [rotation,setRotation] = useState(25);
  const [error,setError] = useState('');
  const host = useRef(null);
  const scene = useRef(null);
  const angle = useRef(rotation);
  const specification = JSON.stringify(nodes);
  useEffect(() => {
    let live = true;
    const element = host.current;
    import('./MilkWebGLScene').then(({createMilkScene}) => {
      if (!live || !element) return;
      scene.current = createMilkScene(element,JSON.parse(specification));
      scene.current.rotate(angle.current);
      setError('');
    }).catch(failure => { if (live) setError(failure.message); });
    return () => { live = false; scene.current?.dispose(); scene.current=null; };
  },[specification]);
  return <section aria-label={label || '3D'} style={style} className="rounded-md border border-neutral-200 p-2">
    <div ref={host} className="h-44 overflow-hidden" />
    {error && <p role="alert">{error}</p>}
    <input className="w-full" aria-label="3D rotation" type="range" min={-180} max={180} value={rotation}
      onChange={event=>{ const value=Number(event.target.value); angle.current=value; setRotation(value); scene.current?.rotate(value); }} />
  </section>;
}

export function MilkTimeline({nodes,label,style,binding,snap,busy,onUpdate}) {
  const [localPosition,setPosition] = useState(0);
  const [localClip,setClip] = useState('');
  const duration = Math.max(1,...nodes.flatMap(track=>track.children.map(({attrs})=>number(attrs.start)+number(attrs.duration,1))));
  const position = clamp(binding?.bindPosition?.value ?? localPosition,0,duration);
  const selected = binding?.bindClip?.value ?? localClip;
  const step = binding?.bindPosition?.type === 'Int' ? Math.max(1,Math.round(number(snap,1))) : number(snap,.1);
  function update(at,clip) {
    const bounded = clamp(Math.round(at/step)*step,0,duration);
    const next = binding?.bindPosition?.type === 'Int' ? Math.floor(bounded) : Number(bounded.toFixed(6));
    const patch={};
    if (binding?.bindPosition) patch[binding.bindPosition.key]=next;
    else setPosition(next);
    if (clip !== undefined) {
      if (binding?.bindClip) patch[binding.bindClip.key]=clip;
      else setClip(clip);
    }
    if (Object.keys(patch).length) onUpdate(patch);
  }
  return <section style={style} aria-label={label || 'Timeline'} className="space-y-2 rounded-md border border-neutral-200 p-2">
    <input type="range" className="w-full" aria-label="Timeline position" min={0} max={duration} step={step}
      disabled={busy} value={position} onChange={event=>update(Number(event.target.value))} />
    <output>{position.toFixed(1)} s</output>
    {nodes.map((track,index) => <div key={index} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-1 text-xs">
      <span className="truncate">{track.attrs.title || index+1}</span>
      <div className="relative h-7 overflow-hidden rounded bg-neutral-100">
        {track.children.map(({attrs},i)=>{
          const id=attrs.id || 'clip-'+index+'-'+i;
          return <button type="button" key={i} disabled={busy} aria-pressed={selected===id}
            className="absolute h-full truncate rounded border border-neutral-200 px-1 text-left"
            style={{left:Math.max(0,number(attrs.start))/duration*100+'%',width:Math.max(0,number(attrs.duration,1))/duration*100+'%',
              background:selected===id ? 'var(--mira-accent)' : 'var(--mira-selection)'}}
            onClick={()=>update(number(attrs.start),id)}>{attrs.title || i+1}</button>;
        })}
        <span aria-hidden="true" className="pointer-events-none absolute h-full border-l-2" style={{left:position/duration*100+'%',borderColor:'var(--mira-accent)'}}/>
      </div>
    </div>)}
  </section>;
}
