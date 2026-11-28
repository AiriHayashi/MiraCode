import {compileMilkGraph} from './milkGraph.mjs';
import { milkBlocks, milkText, milkInputTypes, milkLeaf, milkDataUrl, milkAliases, milkExtraBlocks, milkDataTags } from './milkComponents.mjs';
const name = /^[a-z][\w.-]{0,79}$/i;
const tags = new Set('MiraView NativeFileTree NativeConsole Stack Row Grid Spacer Text Heading Caption Code Button IconButton TextField TextArea Select NumberField Toggle Checkbox Panel Card Divider List Progress Badge Spinner CodeView'.split(' '));
const tagAliases = milkAliases;
const containers = new Set('MiraView Stack Row Grid Panel Card List'.split(' '));
const textual = new Set('Text Heading Caption Code Button IconButton Badge CodeView'.split(' '));
for (const tag of Object.keys({...milkBlocks,...milkExtraBlocks})) { tags.add(tag); containers.add(tag); }
for (const tag of Object.keys(milkText)) { tags.add(tag); textual.add(tag); }
for (const tag of [...Object.keys(milkInputTypes),...milkLeaf]) tags.add(tag);
for (const tag of ['HeaderCell','Cell','ListItem']) textual.add(tag);
const inputTags = new Set(['TextField','TextArea','Select','NumberField','Toggle','Checkbox','RadioGroup','CodeEditor','ComboBox','KeyBindingField','RangeSlider',...Object.keys(milkInputTypes)]);
for (const tag of ['NodeEditor','Node']) { tags.add(tag); containers.add(tag); }
for (const tag of ['InputPort','OutputPort','Connection']) tags.add(tag);
for (const tag of ['Canvas','Viewport3D','Timeline','Track','Workspace','LeadingPanel','Center','TrailingPanel','BottomPanel','Inspector']) { tags.add(tag); containers.add(tag); }
for (const tag of ['Box3D','Mesh','Clip','VideoEditor','PropertyEditor','Skeleton','Ellipse','Polygon',...milkDataTags]) tags.add(tag);
for (const tag of ['NativeFileTree','NativeConsole','NativeSlot']) { tags.add(tag); containers.add(tag); }
tags.add('Drawing');
containers.add('Drawing');
const shapeTags = new Set(['Rectangle','Circle','Line','Path','Ellipse','Polygon']);
const extraAttrs = {
  snap:new Set(['Timeline']),
  history:new Set(['Button','IconButton']),
  href:new Set(['Link']),
  language:new Set(['CodeEditor']), icon:new Set(['Icon']),
  points:new Set(['Polygon']), rx:new Set(['Ellipse']), ry:new Set(['Ellipse']),
  picker:new Set(['Button','IconButton']),
  options:new Set(['Select','RadioGroup','ComboBox']),
  min:new Set(['Slider','RangeSlider','NumberField','Meter']),
  max:new Set(['Slider','RangeSlider','NumberField','Meter']),
  step:new Set(['Slider','RangeSlider','NumberField']),
  open:new Set(['Disclosure','Dialog','Drawer','ToolCallView','TreeItem','Sheet','ConfirmDialog']),
  src:new Set(['Image','Avatar','Audio','Video','MediaPreview']),
  alt:new Set(['Image','Avatar']),
  colspan:new Set(['Cell','HeaderCell']),
  rowspan:new Set(['Cell','HeaderCell']),
  x:new Set(['Rectangle','Node','Box3D']), y:new Set(['Rectangle','Node','Box3D']), z:new Set(['Box3D']),
  mode:new Set(['VideoEditor']),
  asset:new Set(['Mesh']), from:new Set(['Connection']), to:new Set(['Connection']), type:new Set(['InputPort','OutputPort']),
  width:new Set(['Rectangle','Box3D']), start:new Set(['Clip']), duration:new Set(['Clip']), height:new Set(['Rectangle']),
  cx:new Set(['Circle','Ellipse']), cy:new Set(['Circle','Ellipse']), r:new Set(['Circle']),
  x1:new Set(['Line']), y1:new Set(['Line']), x2:new Set(['Line']), y2:new Set(['Line']),
  d:new Set(['Path']), fill:new Set([...shapeTags,'Box3D']), stroke:shapeTags,
};
const fail = message => { throw Error('Mira UI: ' + message); };
const entities = {lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"};
const decode = value => value.replace(/&(lt|gt|amp|quot|apos);/g, (_, key) => entities[key]);

export function isSwayLink(value) {
  if (typeof value !== 'string' || value.length > 256) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}

export function parseMuil(source, commands) {
  const stack = [];
  const sourceTags = new WeakMap();
  let root;
  let count = 0;
  const token = /<!--[\s\S]*?-->|<\/?[A-Za-z][A-Za-z0-9]*(?:\s+[\w-]+\s*=\s*"[^"<>]*")*\s*\/?>|[^<]+/gy;
  for (let offset = 0; offset < source.length;) {
    token.lastIndex = offset;
    const match = token.exec(source);
    if (!match) fail('不正なタグ');
    offset = token.lastIndex;
    const text = match[0];
    if (text.startsWith('<!--')) continue;
    if (!text.startsWith('<')) {
      if (text.trim()) {
        if (!stack.length) fail('ルート外のテキスト');
        if (!textual.has(stack.at(-1).tag)) fail('テキストは Text などの要素の中に配置してください');
        const children = stack.at(-1).children;
        if (typeof children.at(-1) === 'string') children[children.length - 1] += decode(text.trim());
        else children.push(decode(text.trim()));
      }
      continue;
    }
    const sourceTag = /^<\/?(\w+)/.exec(text)[1];
    const tag = Object.hasOwn(tagAliases, sourceTag) ? tagAliases[sourceTag] : sourceTag;
    if (text.startsWith('</')) {
      if (text !== '</' + sourceTag + '>' || sourceTags.get(stack.pop()) !== sourceTag) fail('閉じタグが一致しません');
      continue;
    }
    if (!tags.has(tag) || ++count > 300 || stack.length > 20 ||
        (!stack.length && (root || tag !== 'MiraView')) || (stack.length && (tag === 'MiraView' || !containers.has(stack.at(-1).tag)))) fail('未対応の要素または階層');
    const node = {tag, attrs:{}, children:[]};
    sourceTags.set(node, sourceTag);
    for (const [, key, raw] of text.matchAll(/\s+([\w-]+)\s*=\s*"([^"]*)"/g)) {
      const value = decode(raw);
      if (Object.hasOwn(node.attrs,key) || (!['class','action','id','title','label','value','style','placeholder','set'].includes(key) && !extraAttrs[key]?.has?.(tag)) ||
          value.length > (key === 'src' ? 32000 : 256) ||
          (key === 'src' && (!milkDataUrl.test(value) || (tag !== 'MediaPreview' && !value.toLowerCase().startsWith('data:' + (tag === 'Avatar' ? 'image' : tag.toLowerCase()) + '/')))) ||
          (['min','max','step','colspan','rowspan'].includes(key) && !/^-?\d+(?:\.\d+)?$/.test(value)) ||
          (['x','y','z','start','duration','width','height','cx','cy','r','x1','y1','x2','y2'].includes(key) && !/^-?\d+(?:\.\d+)?$/.test(value)) ||
          (['fill','stroke'].includes(key) && !/^(?:#[a-f0-9]{6}|none|currentColor)$/i.test(value)) ||
          (key === 'snap' && (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) || Number(value) <= 0 || Number(value) > 3600)) ||
          (key === 'history' && !['undo','redo'].includes(value)) ||
          (key === 'href' && !isSwayLink(value)) ||
          (key === 'language' && !/^[a-z][a-z0-9-]{0,31}$/.test(value)) ||
          (['rx','ry'].includes(key) && !/^\d+(?:\.\d+)?$/.test(value)) ||
          (key === 'points' && !/^\s*-?\d+(?:\.\d+)?(?:[ ,]+-?\d+(?:\.\d+)?){5,}\s*$/.test(value)) ||
          (key === 'd' && !/^[MmLlHhVvCcSsQqTtAaZz0-9 ,.\-+]+$/.test(value)) ||
          (key === 'mode' && !['trim','timeline'].includes(value)) ||
          (tag === 'Timecode' && key === 'value' && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 86400000)) ||
          (key === 'picker' && !['open-video','save-video'].includes(value)) ||
          (key === 'open' && !['true','false'].includes(value)) || (['class','id'].includes(key) && !name.test(value)) ||
          (key === 'action' && (!['Button','IconButton','NodeEditor'].includes(tag) || !commands.has(value))) ||
          (key === 'set' && !['Button','IconButton'].includes(tag)) ||
          (key === 'style' && tag !== 'MiraView')) fail('属性を確認してください: ' + key);
      node.attrs[key] = value;
    }
    if (inputTags.has(tag) && !node.attrs.id) fail('入力欄には id が必要です');
    if (stack.length) stack.at(-1).children.push(node);
    else root = node;
    if (!text.endsWith('/>')) stack.push(node);
  }
  const inputs = new Set();
  function check(node) {
    if (typeof node === 'string') return;
    if (inputTags.has(node.tag)) {
      if (inputs.has(node.attrs.id)) fail('入力 ID が重複しています');
      inputs.add(node.attrs.id);
    }
    const children = node.children.filter(child => typeof child !== 'string');
    const hierarchy = {
      Table:['TableCaption','TableHead','TableBody','TableFoot'],DataGrid:['TableCaption','TableHead','TableBody','TableFoot'],TreeView:['TreeItem'],
      TableHead:['TableRow'],TableBody:['TableRow'],TableFoot:['TableRow'],
      TableRow:['HeaderCell','Cell'],OrderedList:['ListItem'],UnorderedList:['ListItem'],
      DefinitionList:['Term','Definition'],Tabs:['Tab'],NodeEditor:['Node','Connection'],Node:['InputPort','OutputPort'],Canvas:['Rectangle','Circle','Line','Ellipse','Polygon','Path'],Viewport3D:['Box3D','Mesh'],
      Timeline:['Track'],Track:['Clip'],Workspace:['LeadingPanel','Center','TrailingPanel','BottomPanel','Row'],Drawing:[...shapeTags],
    };
    if (node.tag === 'SplitView' && children.length !== 2) fail('SplitView には2つのパネルが必要です');
    if (Object.hasOwn(hierarchy,node.tag) && children.some(child => !hierarchy[node.tag].includes(child.tag))) {
      fail('子要素の構成を確認してください: ' + node.tag);
    }
    if (['NativeFileTree','NativeConsole'].includes(node.tag) && children.some(child => child.tag !== 'NativeSlot' ||
        !['replace-Header','append-Content','prepend-Content'].includes(child.attrs.id))) fail('Native UI スロットを確認してください');
    if (node.tag === 'Disclosure' && (children[0]?.tag !== 'Summary' || children.slice(1).some(child => child.tag === 'Summary'))) {
      fail('Disclosure の先頭に Summary を置いてください');
    }
    node.children.forEach(check);
    if (node.tag === 'NodeEditor') node.graph = compileMilkGraph(children);
  }
  if (root) check(root);
  if (stack.length || !root) fail('MiraView が閉じられていません');
  return root;
}

const sizes = {small:'6px',medium:'12px',large:'20px'};
const colors = {surface:'var(--mira-surface)', 'surface.secondary':'var(--mira-button)', text:'var(--mira-text)', accent:'var(--mira-accent)'};
const dimension = value => /^\d{1,3}(?:px|%)$/.test(value) || value === '0';
const props = {
  width:'width',height:'height','min-width':'minWidth','min-height':'minHeight','max-width':'maxWidth','max-height':'maxHeight',
  padding:'padding',margin:'margin',gap:'gap',radius:'borderRadius','font-size':'fontSize',
};
function styleValue(key, value) {
  if (Object.hasOwn(props,key) && (dimension(value) || Object.hasOwn(sizes,value))) return [props[key], sizes[value] || value];
  if (['background','color'].includes(key) && (Object.hasOwn(colors,value) || /^#[a-f\d]{6}$/i.test(value))) return [key,colors[value] || value];
  if (key === 'opacity' && /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) return ['opacity',Number(value)];
  if (key === 'border' && ['none','thin','strong'].includes(value)) return ['border',value === 'none' ? 'none' : (value === 'thin' ? '1px' : '2px') + ' solid var(--mira-border, currentColor)'];
  if (key === 'shadow' && ['none','small','medium','large'].includes(value)) return ['boxShadow',value === 'none' ? 'none' : '0 ' + sizes[value] + ' ' + (Number.parseInt(sizes[value])*2) + 'px #0003'];
  if (key === 'blur' && /^\d{1,2}px$/.test(value)) return ['backdropFilter','blur(' + value + ')'];
  if (key === 'position' && ['static','relative','absolute','sticky'].includes(value)) return ['position',value];
  if (key === 'font' && ['system','mono','serif'].includes(value)) return ['fontFamily',{system:'system-ui',mono:'monospace',serif:'serif'}[value]];
  if (key === 'transition' && /^\d{1,4}ms$/.test(value)) return ['transition','background-color ' + value + ', color ' + value + ', opacity ' + value];
  if (key === 'layout' && ['flex','grid'].includes(value)) return ['display',value];
  if (key === 'direction' && ['horizontal','vertical'].includes(value)) return ['flexDirection',value === 'horizontal' ? 'row' : 'column'];
  if (key === 'flex' && /^[0-9]$/.test(value)) return ['flex',value];
  if (key === 'columns' && /^[1-8]$/.test(value)) return ['gridTemplateColumns',`repeat(${value}, minmax(0, 1fr))`];
  if (key === 'appearance' && value === 'glass') return ['background','color-mix(in srgb, var(--mira-surface) 65%, transparent)'];
  if (key === 'wrap' && ['wrap','nowrap'].includes(value)) return ['flexWrap',value];
  if (key === 'align' && ['start','center','end','stretch'].includes(value)) return ['alignItems',value];
  fail('未対応の Sway 指定: ' + key);
}
export function parseMilk(source) {
  const rules = Object.create(null);
  const rule = /\s*\.([a-z][\w-]*)\s*\{([^{}]*)\}/giy;
  const clean = source.replace(/\/\*[\s\S]*?\*\//g,'').trim();
  for (let offset = 0; offset < clean.length;) {
    rule.lastIndex = offset;
    const match = rule.exec(clean);
    if (!match) fail('Sway の構文エラー');
    offset = rule.lastIndex;
    const style = rules[match[1]] ??= {};
    for (const field of match[2].split(';').map(value => value.trim()).filter(Boolean)) {
      const pair = /^([a-z-]+)\s*:\s*(.+)$/.exec(field);
      if (!pair) fail('Sway のプロパティが不正です');
      const [key, value] = styleValue(pair[1], pair[2].trim());
      style[key] = value;
    }
  }
  return rules;
}

