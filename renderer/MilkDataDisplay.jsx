import React from 'react';
import {cleanPreview} from './DocumentPreviewPanel';
import {renderMarkdown} from './markdownPreview';

const accent = 'var(--mira-accent, #6366f1)';
const palette = [accent,'#0e7490','#a16207','#be185d','#6d28d9','#047857'];
const bounded = (value,min,max) => Math.min(max,Math.max(min,value));
const finite = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e12;
const values = data => Array.isArray(data) ? data.filter(finite) : [];

function diffLines(before,after) {
  const a = before.split('\n').slice(0,100);
  const b = after.split('\n').slice(0,100);
  const scores = Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
  for (let i=a.length-1;i>=0;i--) {
    for (let j=b.length-1;j>=0;j--) {
      scores[i][j] = a[i]===b[j] ? scores[i+1][j+1]+1 : Math.max(scores[i+1][j],scores[i][j+1]);
    }
  }
  const rows = [];
  let i=0;
  let j=0;
  while (i<a.length || j<b.length) {
    if (i<a.length && j<b.length && a[i]===b[j]) { rows.push([' ',a[i++]]); j++; }
    else if (i<a.length && (j===b.length || scores[i+1][j]>=scores[i][j+1])) rows.push(['-',a[i++]]);
    else rows.push(['+',b[j++]]);
  }
  return rows;
}

export default function MilkDataDisplay({ node,style }) {
  const {tag,attrs,data} = node;
  const label = attrs.label || attrs.title || tag;
  if (tag === 'MarkdownPreview') {
    const text = typeof data === 'string' ? data : attrs.value || '';
    const html = cleanPreview(renderMarkdown({document:{content:text}}));
    return <section style={style} aria-label={label} className="mira-markdown-preview"
      dangerouslySetInnerHTML={{__html:html}} />;
  }
  if (['NetworkGraph','GraphView','FlowChart'].includes(tag)) {
    const entries=Array.isArray(data?.nodes) ? data.nodes : [];
    const points=new Map();
    for (const [index,entry] of entries.slice(0,40).entries()) {
      if (typeof entry?.id !== 'string' || points.has(entry.id)) continue;
      const angle=index*Math.PI*2/Math.min(entries.length,40);
      points.set(entry.id,{x:180+Math.cos(angle)*134,y:105+Math.sin(angle)*77,label:String(entry.label ?? entry.id).slice(0,14)});
    }
    const edges=Array.isArray(data?.edges) ? data.edges.slice(0,100) : [];
    return <figure style={style}><figcaption>{label}</figcaption>
      <svg viewBox="0 0 360 210" className="w-full max-w-xl" role="img" aria-label={label}>
        {edges.map((edge,index)=>{
          const from=points.get(edge?.from),to=points.get(edge?.to);
          return from && to && <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="currentColor" opacity=".42"/>;
        })}
        {[...points].map(([id,p])=><g key={id}>
          <circle cx={p.x} cy={p.y} r="5" fill={accent}/>
          <text x={p.x} y={p.y+15} textAnchor="middle" fontSize="9" fill="currentColor">{p.label}</text>
        </g>)}
      </svg>
    </figure>;
  }
  if (tag === 'JSONViewer') return <details aria-label={label} style={style}>
    <summary>{label}</summary><pre className="max-h-72 overflow-auto text-xs">{JSON.stringify(data ?? null,null,2)}</pre>
  </details>;
  if (tag === 'DiffView') {
    const rows = diffLines(typeof data?.before === 'string' ? data.before : '',
      typeof data?.after === 'string' ? data.after : '');
    return <pre aria-label={label} style={style} className="max-h-72 overflow-auto text-xs">
      {rows.map(([operation,line],i)=><span key={i} className={'block '+(operation==='+' ? 'text-emerald-600' : operation==='-' ? 'text-rose-600' : '')}>{operation} {line}</span>)}
    </pre>;
  }
  if (['Gauge','AudioMeter','ProgressRing'].includes(tag)) {
    const value = Number(attrs.value);
    const percent = Number.isFinite(value) ? bounded(value,0,100) : 0;
    if (tag === 'AudioMeter') return <label style={style} className="flex items-center gap-2">
      {label}<meter min={0} max={100} value={percent} /> <output>{percent}%</output>
    </label>;
    return <figure style={style} className="inline-grid justify-items-center gap-1">
      <svg width="68" height="68" viewBox="0 0 68 68" role="img" aria-label={label + ' ' + percent + '%'}>
        <circle cx="34" cy="34" r="28" fill="none" stroke="currentColor" opacity=".15" strokeWidth="5"/>
        <circle cx="34" cy="34" r="28" fill="none" stroke={accent} strokeWidth="5" pathLength="100"
          strokeDasharray={percent + ' 100'} transform="rotate(-90 34 34)"/>
        <text x="34" y="38" textAnchor="middle" fill="currentColor" fontSize="12">{percent}%</text>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>;
  }

  let raw = values(data);
  let content;
  if (tag === 'PieChart') {
    raw = raw.filter(value=>value>0);
    const total = raw.reduce((sum,value)=>sum+value,0);
    let offset=0;
    if (total) content = raw.map((value,i)=>{
      const fraction=value/total*100;
      const start=offset;
      offset+=fraction;
      return <circle key={i} cx="180" cy="90" r="55" fill="none" stroke={palette[i%palette.length]}
        strokeWidth="50" pathLength="100" strokeDasharray={fraction+' 100'} strokeDashoffset={-start}
        transform="rotate(-90 180 90)"><title>{String(value)}</title></circle>;
    });
  } else if (tag === 'Heatmap' && Array.isArray(data)) {
    const rows=data.filter(Array.isArray).slice(0,25).map(row=>row.slice(0,25));
    const cols=Math.max(1,...rows.map(row=>row.length));
    const high=Math.max(1,...rows.flat().filter(finite));
    const w=320/cols;
    const h=135/Math.max(1,rows.length);
    if (rows.flat().some(finite)) content=rows.flatMap((row,y)=>row.map((value,x)=>finite(value) &&
      <rect key={x+':'+y} x={20+x*w} y={20+y*h} width={Math.max(1,w-2)} height={Math.max(1,h-2)}
        fill={accent} opacity={.12+.88*bounded(value/high,0,1)}><title>{String(value)}</title></rect>));
  } else {
    if (tag === 'Histogram' && raw.length) {
      const lo=Math.min(...raw), hi=Math.max(...raw);
      const range=hi-lo || 1;
      const bins=Array(10).fill(0);
      for(const value of raw) bins[Math.min(9,Math.floor((value-lo)/range*10))]++;
      raw=bins;
    }
    const pairs=tag==='ScatterChart' && Array.isArray(data) ? data.filter(point=>
      point && typeof point==='object' && finite(point.x) && finite(point.y)).map(point=>[point.x,point.y])
      : raw.map((value,index)=>[index,value]);
    if (pairs.length) {
      const lo=Math.min(0,...pairs.map(point=>point[1]));
      const hi=Math.max(0,...pairs.map(point=>point[1]));
      const minX=Math.min(...pairs.map(point=>point[0]));
      const maxX=Math.max(...pairs.map(point=>point[0]));
      const baseline=155-135*(0-lo)/(hi-lo || 1);
      const points=pairs.map(([x,y])=>[24+312*(x-minX)/(maxX-minX || 1),155-135*(y-lo)/(hi-lo || 1)]);
      const poly=points.map(point=>point.join(',')).join(' ');
      let marks;
      if (['BarChart','Histogram'].includes(tag)) {
        const width=312/points.length;
        marks=points.map(([,y],i)=><rect key={i} x={24+i*width} y={Math.min(y,baseline)}
          width={Math.max(1,width-2)} height={Math.max(1,Math.abs(y-baseline))} fill={accent}>
          <title>{String(pairs[i][1])}</title></rect>);
      } else if (tag==='ScatterChart') {
        marks=points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r="3" fill={accent}>
          <title>{pairs[i].join(', ')}</title></circle>);
      } else if (tag==='Waveform') {
        const middle=87.5;
        const max=Math.max(1,...raw.map(Math.abs));
        marks=points.map(([x],i)=>{const height=65*Math.abs(raw[i])/max;return <line key={i}
          x1={x} x2={x} y1={middle-height} y2={middle+height} stroke={accent} strokeWidth="2"/>;});
      } else {
        marks=<>
          {tag==='AreaChart' && <polygon points={points[0][0]+','+baseline+' '+poly+' '+points.at(-1)[0]+','+baseline} fill={accent} opacity=".22"/>}
          <polyline points={poly} fill="none" stroke={accent} strokeWidth="2"/>
          {points.length===1 && <circle cx={points[0][0]} cy={points[0][1]} r="3" fill={accent}/>}
        </>;
      }
      content=<><line x1="24" x2="336" y1={tag==='Waveform' ? 87.5 : baseline} y2={tag==='Waveform' ? 87.5 : baseline}
        stroke="currentColor" opacity=".25"/>{marks}</>;
    }
  }
  return <figure style={style} className="min-w-0 rounded-md border border-neutral-300 p-2">
    <figcaption className="text-sm">{label}</figcaption>
    {content ? <svg viewBox="0 0 360 176" role="img" aria-label={label} className="w-full max-w-xl">{content}</svg>
      : <span aria-label={label}>—</span>}
  </figure>;
}
