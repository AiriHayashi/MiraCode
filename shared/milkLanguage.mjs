import {parseMilk} from './milk.mjs';
import {parse as parseTheme} from '../main/miraConfig.mjs';
import {parseMilkView} from './milkView.mjs';
import {milkBlocks,milkText,milkInputTypes,milkLeaf,milkAliases,milkExtraBlocks,milkDataTags} from './milkComponents.mjs';

export const milkSymbols = [...new Set([
  'View','view','VStack','HStack','Grid','Text','Heading','Button','TextField','Select',
  'NodeEditor','Node','InputPort','OutputPort','Connection','Drawing','Canvas','Viewport3D','Box3D','Mesh','VideoEditor',
  'Timeline','Track','Clip','Workspace','LeadingPanel','Center','TrailingPanel','BottomPanel','Inspector',
  'Native.FileTree','Native.Console','Native.Editor','Mira.FileTree','Mira.Console','Mira.Editor','Html','HtmlDocument','Style','state','computed','let','if','else','import','fn','for','in','List','Record','length','append','at','remove','replace','move',
  ...Object.keys(milkBlocks),...Object.keys(milkText),...Object.keys(milkInputTypes),...milkLeaf,...Object.keys(milkAliases),...Object.keys(milkExtraBlocks),...milkDataTags,
  'component','Use','PropertyEditor','Skeleton','Ellipse','Polygon','NodePort',
])];
export function compileMilkPreview(source,state,symbols) {
  if (source.length > 65536) throw Error('Sway は64KBまでです');
  // Enable preview of declared command labels without handing them an execution context.
  const commands = new Set([...source.matchAll(/\baction\s*(?::\s*|=\s*)"([\w.-]+)"/g)].map(match=>match[1]));
  return {...parseMilkView(source,commands,state,symbols),title:'Sway'};
}
export function milkDiagnostic(source, filename = '') {
  try {
    if (/\.(?:swaystyle|milkstyle)$/i.test(filename)) {
      compileSwayStyle(source);
    } else {
      compileMilkPreview(source);
    }
    return null;
  }
  catch (error) {
    const offset = Math.min(source.length,Number(/位置 (\d+)/.exec(error.message)?.[1] || 0));
    const lines = source.slice(0,offset).split('\n');
    return {message:error.message,line:lines.length-1,column:lines.at(-1).length};
  }
}

export function swayDeclarations(source) {
  if (source.length > 65536) return [];
  const tokens = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\r\n])*"|\b(view|state|computed|let|const|fn|component)[ \t]+([A-Za-z_][\w-]*)/g;
  const declarations = [];
  let offset = 0;
  let line = 0;
  let lineStart = 0;
  for (const match of source.matchAll(tokens)) {
    if (!match[1]) continue;
    for (; offset < match.index; offset++) {
      if (source[offset] === '\n') { line++; lineStart = offset + 1; }
    }
    const character = offset - lineStart + match[0].length - match[2].length;
    declarations.push({name:match[2],kind:match[1],line,character,offset:match.index});
  }
  return declarations;
}

export function compileSwayStyle(source) {
  if (source.length > 65536) throw Error('SwayStyle は64KBまでです');
  const content = source.trimStart().replace(/^(?:(?:\/\/|#)[^\r\n]*\s*|\/\*[\s\S]*?\*\/\s*)*/, '');
  return content.startsWith('.') || !content ? parseMilk(content) : parseTheme(source);
}

export function swayViewRename(source, line, character) {
  if (milkDiagnostic(source)) return null;
  return swayDeclarations(source).find(item => item.kind === 'view' && item.line === line &&
    character >= item.character && character < item.character + item.name.length) ?? null;
}

export function swayLexicalSymbol(source, line, character) {
  const symbols = [];
  try { compileMilkPreview(source, undefined, symbols); }
  catch { return null; }
  const lines = source.split('\n');
  if (!Number.isInteger(line) || !Number.isInteger(character) || line < 0 ||
      character < 0 || character >= (lines[line]?.length ?? 0)) return null;
  const offset = lines.slice(0,line).reduce((total,text)=>total+text.length+1,character);
  for (const symbol of symbols) {
    if (symbol.kind === 'state') continue;
    const positions = [symbol.start,...symbol.references];
    const selected = positions.find(start=>offset >= start && offset < start+symbol.name.length);
    if (selected === undefined) continue;
    const rangeAt = start => {
      const before = source.slice(0,start).split('\n');
      const begin = {line:before.length-1,character:before.at(-1).length};
      return {start:begin,end:{...begin,character:begin.character+symbol.name.length}};
    };
    return {...symbol,range:rangeAt(selected),declaration:rangeAt(symbol.start),usages:symbol.references.map(rangeAt)};
  }
  return null;
}
