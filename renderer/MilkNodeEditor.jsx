import React, {useRef,useState} from 'react';
import {useLocale} from './i18n';
import {canConnect} from '../shared/milkGraph.mjs';

export default function MilkNodeEditor({graph,label,style,onChange,onRun,busy}) {
  const {t} = useLocale();
  const [current,setCurrent] = useState(graph);
  const [history,setHistory] = useState({past:[],future:[]});
  const [output,setOutput] = useState(null);
  const [zoom,setZoom] = useState(1);
  const drag = useRef(null);
  const active = useRef(graph);

  function update(next) { active.current = next; setCurrent(next); onChange?.(next); }
  function checkpoint(previous) {
    setHistory(items => ({past:[...items.past.slice(-29),previous],future:[]}));
  }
  function historyMove(backward) {
    const items = backward ? history.past : history.future;
    if (!items.length) return;
    const previous = active.current;
    update(items.at(-1));
    setHistory(backward ? {past:items.slice(0,-1),future:[...history.future,previous]}
      : {past:[...history.past,previous],future:items.slice(0,-1)});
  }
  function moveNode(id,x,y) {
    const limit = value => Math.max(0,Math.min(1400,Math.round(value)));
    update({...active.current,nodes:active.current.nodes.map(node => node.id === id ? {...node,x:limit(x),y:limit(y)} : node)});
  }
  function endpoint(value) {
    const [nodeId,portId] = value.split('.');
    const node = current.nodes.find(item => item.id === nodeId);
    const index = node.ports.findIndex(port => port.id === portId);
    return {x:node.x+(node.ports[index].direction === 'output' ? 148 : 0), y:node.y+41+index*25};
  }
  function portClick(node,port) {
    const name = node.id + '.' + port.id;
    if (port.direction === 'output') { setOutput(output === name ? null : name); return; }
    const edge = {from:output,to:name};
    if (!output || !canConnect(current.nodes,edge) || (current.edges.length >= 96 && !current.edges.some(item => item.to === name))) return;
    checkpoint(active.current);
    update({...current,edges:[...current.edges.filter(item => item.to !== name),edge]});
    setOutput(null);
  }
  return <section style={style} aria-label={label || 'Node Editor'} className="rounded-xl border border-neutral-200">
    <div className="flex flex-wrap items-center gap-2 p-2 text-xs">
      <button type="button" disabled={!history.past.length} onClick={() => historyMove(true)}>Undo</button>
      <button type="button" disabled={!history.future.length} onClick={() => historyMove(false)}>Redo</button>
      {onRun && <button type="button" className="mira-status-action" disabled={busy} onClick={onRun}>{t('milk.runGraph')}</button>}
      <label className="ml-auto flex items-center gap-1">Zoom
        <input type="range" min=".5" max="2" step=".1" value={zoom} onChange={event => setZoom(Number(event.target.value))} />
      </label>
    </div>
    <div className="h-72 overflow-auto" style={{backgroundImage:'radial-gradient(var(--mira-border) 1px, transparent 1px)',backgroundSize:'16px 16px'}}>
      <div style={{width:1600*zoom,height:1600*zoom,position:'relative'}}>
        <div style={{width:1600,height:1600,transform:'scale('+zoom+')',transformOrigin:'top left',position:'absolute'}}>
          <svg width="1600" height="1600" aria-hidden="true" className="pointer-events-none absolute inset-0">
            {current.edges.map(edge => {
              const a=endpoint(edge.from), b=endpoint(edge.to);
              return <path key={edge.to} fill="none" stroke="var(--mira-accent)"
                d={`M ${a.x} ${a.y} C ${a.x+45} ${a.y}, ${b.x-45} ${b.y}, ${b.x} ${b.y}`} />;
            })}
          </svg>
          {current.nodes.map(node => <div key={node.id} className="absolute rounded-lg border border-neutral-200 bg-white text-xs"
            style={{left:node.x,top:node.y,width:148}}>
            <button type="button" className="mira-titlebar block h-7 w-full touch-none truncate px-2 text-left font-semibold"
              aria-label={node.title + ' · move with arrows'}
              onPointerDown={event => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current={node,previous:active.current,x:event.clientX,y:event.clientY};
              }}
              onPointerMove={event => {
                if (!drag.current) return;
                const {node,x,y}=drag.current;
                moveNode(node.id,node.x + (event.clientX-x)/zoom,node.y + (event.clientY-y)/zoom);
              }}
              onLostPointerCapture={() => {
                if (drag.current && drag.current.previous !== active.current) checkpoint(drag.current.previous);
                drag.current=null;
              }}
              onKeyDown={event => {
                const offset={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[event.key];
                if (!offset) return;
                event.preventDefault();
                checkpoint(active.current);
                moveNode(node.id,node.x+offset[0],node.y+offset[1]);
              }}>{node.title}</button>
            {node.ports.map(port => <button type="button" key={port.id}
              aria-pressed={port.direction === 'output' ? output === node.id+'.'+port.id : undefined}
              disabled={port.direction === 'input' && (!output || !canConnect(current.nodes,{from:output,to:node.id+'.'+port.id}))}
              className={`block h-[25px] w-full truncate px-2 ${port.direction === 'output' ? 'text-right' : 'text-left'}`}
              onClick={() => portClick(node,port)}>{port.direction === 'input' ? '● ' : ''}{port.id} · {port.type}{port.direction === 'output' ? ' ●' : ''}</button>)}
          </div>)}
        </div>
      </div>
    </div>
  </section>;
}
