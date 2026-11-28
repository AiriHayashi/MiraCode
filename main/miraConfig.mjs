// MiraScript v1: a deliberately small, non-executable configuration language.
// Syntax: section { property: value; } with // or # comments.
// No eval, imports, expressions, interpolation, or arbitrary property names.
const DEFAULTS = Object.freeze({
  theme: 'light', opacity: 1, surfaceOpacity: 1,
  colors: { background: '#ffffff', surface: '#ffffff', text: '#171717', muted: '#737373', border: '#e5e5e5', accent: '#2563eb', button: '#f5f5f5', selection: '#e5e7eb', error: '#dc2626' },
  editor: { fontSize: 13, lineHeight: 24, fontFamily: 'SFMono-Regular, SF Mono, Menlo, Monaco, monos', minimap: true, wordWrap: true, background: '#ffffff', foreground: '#171717' },
  syntax: {}, extensions: []
});
const syntaxDefaults = { light: { comment: '#789078', keyword: '#9A4D91', string: '#B34A43', number: '#6454A4', type: '#3C777B', function: '#366D9A', variable: '#252525', operator: '#626262', tag: '#9A4D91', attribute: '#366D9A', delimiter: '#626262', regexp: '#B34A43', class: '#3C777B', constant: '#6454A4', parameter: '#252525', property: '#252525', cursor: '#007AFF', lineNumber: '#B8B8B8', activeLineNumber: '#666666', lineHighlight: '#F7F8FA', selection: '#DCEBFA', gutter: '#FFFFFF', bracket: '#B5CDE8' }, dark: { comment: '#718A78', keyword: '#C792EA', string: '#ECC48D', number: '#F78C6C', type: '#82AAFF', function: '#82AAFF', variable: '#D6DEEB', operator: '#89DDFF', tag: '#F07178', attribute: '#C792EA', delimiter: '#89DDFF', regexp: '#ECC48D', class: '#FFCB6B', constant: '#F78C6C', parameter: '#D6DEEB', property: '#D6DEEB', cursor: '#FFE16B', lineNumber: '#6B7C93', activeLineNumber: '#B5C7E3', lineHighlight: '#172135', selection: '#284F75', gutter: '#0B1220', bracket: '#46627F' } };
const syntaxKeys = Object.keys(syntaxDefaults.light);
const colorKeys = ['background','surface','text','muted','border','accent','button','selection','error'];
const terminalKeys = [
  'background', 'foreground', 'cursor', 'cursorAccent', 'selectionBackground',
  'selectionForeground', 'selectionInactiveBackground',
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue',
  'brightMagenta', 'brightCyan', 'brightWhite',
];
const defaultsFor = (theme) => ({ ...DEFAULTS, theme, colors: { ...DEFAULTS.colors, ...(theme === 'dark' ? {background:'#181818',surface:'#222222',text:'#e5e5e5',muted:'#a3a3a3',border:'#444444',accent:'#60a5fa',button:'#333333',selection:'#374151',error:'#f87171'} : {}) }, editor: { ...DEFAULTS.editor, ...(theme === 'dark' ? {background:'#181818',foreground:'#e5e5e5'} : {}) }, syntax: { ...syntaxDefaults[theme] }, terminal: {}, extensions: [] });
function normalize(raw) {
  const theme = raw.theme === 'dark' ? 'dark' : 'light';
  const out = defaultsFor(theme);
  const color = value => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
  const range = (v,min,max,fallback) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  out.opacity = range(raw.opacity,0.3,1,1);
  out.surfaceOpacity = range(raw.surfaceOpacity,0.1,1,1);
  for (const key of colorKeys) if (color(raw.colors?.[key])) out.colors[key] = raw.colors[key];
  out.editor.fontSize = range(raw.editor?.fontSize,10,36,13);
  out.editor.lineHeight = range(raw.editor?.lineHeight,14,64,24);
  if (typeof raw.editor?.fontFamily === 'string' && raw.editor.fontFamily.length <= 160 && !/[<>;{}]/.test(raw.editor.fontFamily)) out.editor.fontFamily = raw.editor.fontFamily;
  if (typeof raw.editor?.minimap === 'boolean') out.editor.minimap = raw.editor.minimap;
  if (typeof raw.editor?.wordWrap === 'boolean') out.editor.wordWrap = raw.editor.wordWrap;
  for (const key of ['background','foreground']) if (color(raw.editor?.[key])) out.editor[key] = raw.editor[key];
  for (const key of syntaxKeys) if (color(raw.syntax?.[key])) out.syntax[key] = raw.syntax[key];
  for (const key of terminalKeys) if (color(raw.terminal?.[key])) out.terminal[key] = raw.terminal[key];
  if (Array.isArray(raw.extensions)) out.extensions = raw.extensions.filter(v => typeof v === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(v)).slice(0,100);
  return out;
}
function tokenize(input) {
  if (typeof input !== 'string' || input.length > 65536) throw new Error('.miraのサイズが大きすぎます');
  const tokens=[]; const pattern=/\s+|\/\/[^\n]*|#[0-9a-fA-F]{6}\b|#[^\n]*|"(?:\\.|[^"\\])*"|[A-Za-z_][A-Za-z0-9_-]*|\d+(?:\.\d+)?|[{}:;,\[\]]/gy;
  let i=0;
  while(i<input.length){pattern.lastIndex=i;const match=pattern.exec(input);if(!match)throw new Error(`設定ファイル: 構文エラー: ${i+1}文字目`);i=pattern.lastIndex;const t=match[0];if(!/^\s|^\/\/|^#(?![0-9a-fA-F]{6}$)/.test(t))tokens.push(t);}
  return tokens;
}
function parse(input) {
  const t=tokenize(input);let i=0;
  const take=expected=>{const value=t[i++];if(value!==expected)throw new Error(`設定ファイル: 構文エラー: ${expected} が必要です (${value||'EOF'})`);};
  const value=()=>{const v=t[i++];if(v===undefined)throw new Error('設定ファイル: 値がありません');if(v==='true')return true;if(v==='false')return false;if(/^\d/.test(v))return Number(v);if(v.startsWith('"')){try{return JSON.parse(v)}catch{throw new Error('設定ファイル: 文字列が不正です')}}if(/^#[0-9a-fA-F]{6}$/.test(v))return v;throw new Error(`設定ファイル: 不正な値: ${v}`)};
  const raw={};
  while(i<t.length){const section=t[i++];if(!['appearance','colors','editor','syntax','terminal','extensions'].includes(section))throw new Error(`設定ファイル: 不明なセクション: ${section}`);take('{');const obj=Object.create(null);while(t[i]!=='}'){if(i>=t.length)throw new Error('設定ファイル: 閉じ括弧がありません');const key=t[i++];take(':');if(t[i]==='['){i++;const arr=[];while(t[i]!==']'){arr.push(value());if(t[i]===',')i++;else if(t[i]!==']')throw new Error('設定ファイル: 配列の区切りが不正です')}i++;obj[key]=arr;}else obj[key]=value();if(t[i]===';')i++;else if(t[i]!=='}')throw new Error('設定ファイル: セミコロンが必要です');}i++;if(section==='appearance'){for(const k of ['theme','opacity','surfaceOpacity'])if(k in obj)raw[k]=obj[k]}else if(section==='extensions')raw.extensions=obj.enabled;else raw[section]=obj;}
  return normalize(raw);
}
function serialize(raw) {
  const s=normalize(raw);const q=v=>JSON.stringify(v);const section=(name,values)=>`${name} {\n${Object.entries(values).map(([k,v])=>`  ${k}: ${typeof v==='string' && /^#[0-9a-fA-F]{6}$/.test(v)?v:q(v)};`).join('\n')}\n}`;
  return '// MiraCode project appearance and editor settings\n// Changes can also be made from Settings. No JavaScript is executed.\n\n'+[
    section('appearance',{theme:s.theme,opacity:s.opacity,surfaceOpacity:s.surfaceOpacity}),
    section('colors',s.colors),section('editor',s.editor),section('syntax',s.syntax),
    ...(Object.keys(s.terminal).length ? [section('terminal',s.terminal)] : []),
    section('extensions',{enabled:s.extensions})
  ].join('\n\n')+'\n';
}
export { parse, serialize, normalize, defaultsFor };
