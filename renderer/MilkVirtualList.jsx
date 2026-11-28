import React,{useEffect,useRef,useState} from 'react';

const rowHeight=32;
const panelHeight=224;
const overscan=3;

export default function MilkVirtualList({ data, label, style }) {
  const items=Array.isArray(data) ? data : [];
  const viewport=useRef(null);
  const [scroll,setScroll]=useState(0);
  const effective=Math.min(scroll,Math.max(0,items.length*rowHeight-panelHeight));
  const start=Math.max(0,Math.floor(effective/rowHeight)-overscan);
  const end=Math.min(items.length,start+Math.ceil(panelHeight/rowHeight)+overscan*2);
  useEffect(()=>{
    if (viewport.current && scroll !== effective) viewport.current.scrollTop=effective;
  },[scroll,effective]);
  return <div style={style} aria-label={label || '一覧'}>
    <div ref={viewport} tabIndex={0} role="list" aria-label={label || '一覧'}
      className="overflow-auto rounded-md border border-neutral-300"
      style={{height:panelHeight}} onScroll={event=>setScroll(event.currentTarget.scrollTop)}>
      <div role="presentation" style={{height:items.length*rowHeight,position:'relative'}}>
        {items.slice(start,end).map((item,index)=>{
          const title=typeof item === 'object' && item !== null ? item.title : item;
          const text=typeof title === 'string' || typeof title === 'number' ? String(title) : '';
          return <div key={start+index} role="listitem" aria-posinset={start+index+1} aria-setsize={items.length}
            title={text} className="absolute inset-x-0 truncate border-b border-neutral-200 px-2 leading-8"
            style={{top:(start+index)*rowHeight,height:rowHeight}}>{text}</div>;
        })}
      </div>
    </div>
  </div>;
}
