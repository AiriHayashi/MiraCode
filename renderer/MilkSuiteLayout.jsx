import React,{useEffect,useState} from 'react';
import { milkExtraBlocks } from '../shared/milkComponents.mjs';

const classes = {
  ZStack:'grid min-w-0', Flex:'flex min-w-0 flex-wrap gap-2',
  ScrollView:'max-h-72 overflow-auto', ResizablePanel:'min-h-16 resize-y overflow-auto border rounded-md p-2',
  Group:'space-y-2', Overlay:'relative rounded-md border p-2',
  FloatingPanel:'rounded-md border p-2 shadow-md', Dock:'flex flex-wrap gap-2 border-t p-2',
  Sidebar:'min-w-0 rounded-md border p-2', Breadcrumb:'flex flex-wrap items-center gap-2',
  ActivityBar:'flex flex-wrap gap-2', StatusBar:'flex flex-wrap items-center gap-2 border-t p-2 text-xs',
  PropertyList:'space-y-1', KeyValueView:'space-y-1', ChatView:'space-y-2',
  ChatMessage:'max-w-full rounded-md border p-2', ConversationList:'space-y-1', AgentTaskList:'space-y-1',
  LayerPanel:'space-y-1 rounded-md border p-2', MediaBrowser:'space-y-2',
  ExportPanel:'space-y-2 rounded-md border p-2', EffectPanel:'space-y-2 rounded-md border p-2',
  TransportControls:'flex flex-wrap items-center gap-2', NodeInspector:'space-y-2 rounded-md border p-2',
  TreeView:'space-y-1', Tooltip:'inline-flex gap-1',
  DataGrid:'w-full border-collapse text-sm', KanbanBoard:'flex gap-3 overflow-auto',
};

export default function MilkSuiteLayout({ tag,attrs,style,children }) {
  const [split,setSplit]=useState(50);
  const [dismissed,setDismissed]=useState(false);
  useEffect(()=>{
    if (tag!=='Toast') return;
    setDismissed(false);
    const timer=setTimeout(()=>setDismissed(true),4500);
    return ()=>clearTimeout(timer);
  },[tag,attrs.label,attrs.title,attrs.value]);
  const label=attrs.label||attrs.title;
  if (tag==='Toast' || tag==='Notification') return dismissed ? null :
    <aside role="status" style={style} aria-label={label} className="rounded-md border p-2 text-sm">
      {children.length ? children : attrs.value}
    </aside>;
  if (tag==='SplitView') return <section style={style} aria-label={label}>
    <input type="range" min="15" max="85" aria-label={label || 'Split view'} value={split}
      className="w-full" onChange={event=>setSplit(Number(event.target.value))}/>
    <div className="grid gap-2" style={{gridTemplateColumns:'minmax(0, '+split+'fr) minmax(0, '+(100-split)+'fr)'}}>{children}</div>
  </section>;
  if (tag==='ZStack') return <div style={style} aria-label={label} className={classes.ZStack}>
    {children.map((child,index)=><div key={index} className="min-w-0" style={{gridArea:'1 / 1'}}>{child}</div>)}
  </div>;
  if (tag==='Drawer' || tag==='ToolCallView' || tag==='TreeItem') return <details style={style} open={attrs.open==='true' || undefined}
    className="rounded-md border p-2"><summary>{label || tag}</summary>{children}</details>;
  if (tag==='Tooltip') return <span style={style} title={label} aria-label={label} className={classes.Tooltip}>{children}</span>;
  const component=milkExtraBlocks[tag];
  return React.createElement(component,{style,className:classes[tag],'aria-label':label},children);
}
