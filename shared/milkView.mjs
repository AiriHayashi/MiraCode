import {milkJavaScriptExpression} from './milkCodegen.mjs';
import {milkNativeSchema,applyMilkNativeEdit} from './milkNativeRegistry.mjs';
import { milkText, milkAliases, milkDataTags } from './milkComponents.mjs';
import { normalizeMilkState } from './milkData.mjs';
import { parseMuil, parseMilk } from './milk.mjs';

const htmlElements = new Set('div section article header footer main aside p span h1 h2 h3 h4 h5 h6 strong em b i small code pre blockquote ul ol li dl dt dd table thead tbody tfoot tr th td caption figure figcaption details summary kbd samp mark time hr br'.split(' '));
const voidElements = new Set(['br','hr']);
const aliases = milkAliases;
const textElements = new Set(['Text','Heading','Caption','Code','Button','IconButton','Badge','CodeView','HeaderCell','Cell','ListItem',...Object.keys(milkText)]);
const modifiers = {
  padding:'padding', margin:'margin', spacing:'gap', gap:'gap',
  width:'width', height:'height', cornerRadius:'radius', fontSize:'font-size',
  background:'background', foreground:'color', foregroundColor:'color',
  alignment:'align', appearance:'appearance',
};
const fail = reason => { throw Error('Sway UI: ' + reason); };
const escape = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);
const decode = value => value.replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, key) =>
  ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0'})[key]);

function parseHtml(source, limit) {
  const root = {tag:'Html',attrs:{},children:[]};
  const stack = [root];
  const token = /<!--[\s\S]*?-->|<\/?[a-z][a-z0-9]*(?:\s+class\s*=\s*(?:"[a-zA-Z0-9_:\s-]{1,512}"|'[a-zA-Z0-9_:\s-]{1,512}'))?\s*\/?>|[^<]+/gy;
  for (let offset = 0; offset < source.length;) {
    token.lastIndex = offset;
    const match = token.exec(source);
    if (!match) fail('HTML には対応する要素と class 属性だけを指定できます');
    offset = token.lastIndex;
    const raw = match[0];
    if (raw.startsWith('<!--')) continue;
    if (!raw.startsWith('<')) { stack.at(-1).children.push(decode(raw)); continue; }
    const tag = /^<\/?([a-z][a-z0-9]*)/.exec(raw)[1];
    if (!htmlElements.has(tag)) fail('未対応の HTML 要素: ' + tag);
    if (raw.startsWith('</')) {
      if (raw !== '</' + tag + '>' || stack.length === 1 || stack.pop().htmlTag !== tag) fail('HTML の終了タグが一致しません');
      continue;
    }
    limit();
    const className = /\sclass\s*=\s*["']([a-zA-Z0-9_:\s-]+)["']/.exec(raw)?.[1];
    const node = {tag:'HtmlElement',htmlTag:tag,attrs:className ? {class:className} : {},children:[]};
    stack.at(-1).children.push(node);
    if (!voidElements.has(tag) && !raw.endsWith('/>')) {
      if (stack.length >= 20) fail('HTML の階層が深すぎます');
      stack.push(node);
    }
  }
  if (stack.length !== 1) fail('HTML の終了タグがありません');
  return root;
}

export function parseMilkView(input, commands = new Set(), inputState = {}, symbols = null) {
  const state = normalizeMilkState(inputState);
  const source = input.replace(/^\uFEFF/,'');
  const legacyCheck = source.replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/, '');
  if (legacyCheck.startsWith('<')) return {tree:parseMuil(source,commands),styles:{}};
  let offset = 0;
  const end = source.trimEnd().length;
  let cachedToken;
  let cachedOffset = -1;
  let count = 0;
  let expressionDepth = 0;
  let requiresInterpreter = false;
  const scopes = [new Map()];
  const functions = new Map();
  const components = new Map();
  let componentDepth = 0;
  let steps = 0;
  function tick() {
    if (++steps > 30000) fail('実行ステップ数の上限を超えました');
  }
  const types = ['Int','Float','Bool','String','List','Record'];
  const symbolScopes = symbols && [new Map()];
  const stateDefaults = new Map();
  const stateTypes = new Map();
  const bindingScopes = [new Map()];
  const precedence = new Map([
    ['??',1],['==',2],['!=',2],['<',3],['<=',3],['>',3],['>=',3],
    ['+',4],['-',4],['*',5],['/',5],['%',5],
  ]);
  const styles = Object.create(null);
  const token = /\s*(?:(\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)|([A-Za-z_][\w-]*|\d+(?:\.\d+)?|"""[\s\S]*?"""|"(?:[^"\\\r\n]|\\.)*"|\?\?|\+=|-=|==|!=|<=|>=|[{}\[\]().,:;=<>!+*$\/%-]))/y;
  function peek() {
    for (;;) {
      if (offset >= end) return null;
      if (offset === cachedOffset) return cachedToken;
      token.lastIndex = offset;
      const match = token.exec(source);
      if (!match) fail('構文を確認してください（位置 ' + offset + '）');
      if (!match[1]) {
        cachedOffset = offset;
        cachedToken = {value:match[2],end:token.lastIndex};
        return cachedToken;
      }
      offset = token.lastIndex;
    }
  }
  function next(expected) {
    const value = peek();
    if (!value || (expected && value.value !== expected)) fail('必要な記号: ' + (expected || '値'));
    tick();
    offset = value.end;
    return value.value;
  }
  function take(value) {
    if (peek()?.value !== value) return false;
    next(value);
    return true;
  }
  function limit() {
    if (++count > 300) fail('要素数は300個までです');
  }
  function argumentsUntil(close, read, maximum = 100) {
    const items = [];
    if (!take(close)) {
      do {
        if (items.length >= maximum) fail('引数または要素が多すぎます');
        items.push(read());
      } while (take(','));
      next(close);
    }
    return items;
  }
  function collectionCall(name, args) {
    const [list,index,item] = args;
    const size = {length:1, append:2, at:2, remove:2, replace:3, move:3};
    if (!Object.hasOwn(size,name)) fail('未定義の関数: ' + name);
    if (args.length !== size[name] || !Array.isArray(list)) fail(name + ' のリスト引数を確認してください');
    if (name === 'length') return list.length;
    if (name === 'append') {
      if (list.length >= 100) fail('リストは100件までです');
      return [...list,index];
    }
    if (!Number.isSafeInteger(index) || index < 0 || index >= list.length) fail('リストの添字が範囲外です');
    if (name === 'at') return list[index];
    if (name === 'remove') return list.filter((_,i) => i !== index);
    if (name === 'replace') return list.map((entry,i) => i === index ? item : entry);
    if (!Number.isSafeInteger(item) || item < 0 || item >= list.length) fail('移動先が範囲外です');
    const moved = list.slice();
    moved.splice(item,0,...moved.splice(index,1));
    return moved;
  }
  function invoke(name,args) {
    const fn = functions.get(name);
    if (!fn) return collectionCall(name,args);
    if (fn.params.length !== args.length || fn.params.some((param,index) => !compatible(param.type,args[index]))) {
      fail(name + ' の引数の数または型を確認してください');
    }
    const caller = offset;
    const locals = scopes.splice(1);
    scopes.push(new Map(fn.params.map((param,index) => [param.name,args[index]])));
    const callerSymbols = symbolScopes?.splice(1);
    symbolScopes?.push(new Map());
    offset = fn.start;
    try {
      const result = value();
      if (peek()?.value !== ';' || peek().end !== fn.end) fail(name + ' の関数本体を確認してください');
      if (!compatible(fn.type,result)) fail(name + ' の戻り値の型を確認してください');
      return result;
    } finally {
      offset = caller;
      scopes.splice(1,1,...locals);
      symbolScopes?.splice(1,1,...callerSymbols);
    }
  }
  function readFunction() {
    requiresInterpreter = true;
    next('fn');
    const name = next();
    if (!/^[a-z][a-zA-Z0-9_]*$/.test(name) || functions.has(name) || functions.size >= 32 ||
        ['length','append','at','remove','replace','move'].includes(name)) fail('関数名を確認してください');
    next('(');
    const params = argumentsUntil(')', () => {
      const name = next();
      next(':');
      const type = next();
      if (!/^[a-z][a-zA-Z0-9_]*$/.test(name) || !types.includes(type)) fail('関数の引数宣言を確認してください');
      return {name,type};
    }, 12);
    if (new Set(params.map(param=>param.name)).size !== params.length) fail('関数の引数名が重複しています');
    next(':');
    const type = next();
    if (!types.includes(type)) fail('関数の戻り値の型を確認してください');
    next('=');
    const start = offset;
    if (peek()?.value === ';') fail('関数の式が必要です');
    while (next() !== ';') { /* Store the expression for evaluation with actual arguments. */ }
    functions.set(name,{params,type,start,end:offset});
  }
  function readComponent() {
    next('component');
    const name = next();
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name) || components.has(name) || components.size >= 32) {
      fail('コンポーネント名が不正か重複しています');
    }
    next('(');
    const params = argumentsUntil(')', () => {
      const key = next();
      next(':');
      const type = next();
      if (!/^[a-z][A-Za-z0-9_]*$/.test(key) || !types.includes(type)) fail('コンポーネントの引数宣言を確認してください');
      return {key,type};
    }, 12);
    if (new Set(params.map(param=>param.key)).size !== params.length) fail('引数名が重複しています');
    const start = offset;
    skipBlock();
    components.set(name,{params,start,end:offset});
    requiresInterpreter = true;
  }
  function useComponent(depth) {
    if (depth === 0) fail('Use は view 内で使用してください');
    next('.');
    const name = next();
    const component = components.get(name);
    if (!component) fail('未定義のコンポーネント: ' + name);
    next('(');
    const pairs = argumentsUntil(')', () => {
      const key = next();
      next(':');
      const entry = value();
      return [key,entry];
    }, 12);
    const args = new Map(pairs);
    if (pairs.length !== args.size || args.size !== component.params.length || component.params.some(({key,type}) =>
      !args.has(key) || !compatible(type,args.get(key)))) fail(name + ' の引数名または型を確認してください');
    if (componentDepth >= 12) fail('コンポーネントの入れ子が深すぎます');
    componentDepth++;
    const caller = offset;
    const lexical = scopes.splice(1);
    const bindings = bindingScopes.splice(1);
    const symbols = symbolScopes?.splice(1);
    scopes.push(args);
    symbolScopes?.push(new Map());
    decorations.push({style:{}});
    offset = component.start;
    try {
      const content = block(depth+1);
      if (offset !== component.end) fail(name + ' の定義範囲が不正です');
      return '<Stack>' + content + '</Stack>';
    } finally {
      offset = caller;
      scopes.splice(1,1,...lexical);
      bindingScopes.splice(1,0,...bindings);
      symbolScopes?.splice(1,1,...symbols);
      componentDepth--;
    }
  }
  function atom() {
    const location = peek();
    const item = next();
    if (item === '[') {
      requiresInterpreter = true;
      return argumentsUntil(']', () => value());
    }
    if (item === '{') {
      requiresInterpreter = true;
      const pairs = argumentsUntil('}', () => {
        const key = next();
        if (!/^[a-zA-Z][\w]{0,39}$/.test(key)) fail('レコードのキーを確認してください');
        next(':');
        return [key,value()];
      }, 32);
      if (new Set(pairs.map(([key])=>key)).size !== pairs.length) fail('レコードのキーが重複しています');
      return Object.fromEntries(pairs);
    }
    if (item === '(') {
      const result = value();
      next(')');
      return result;
    }
    if (item === '-' || item === '!') {
      const operand = value(6);
      if (item === '!' && typeof operand === 'boolean') return !operand;
      if (item === '-' && typeof operand === 'number') return -operand;
      fail('単項演算の型が一致しません');
    }
    if (item.startsWith('"')) {
      try { return JSON.parse(item); } catch { fail('文字列のエスケープが不正です'); }
    }
    if (/^\d/.test(item)) {
      const number = Number(item);
      if (!Number.isFinite(number)) fail('数値が範囲外です');
      return number;
    }
    if (item === '.') return next();
    if (item === 'state' && take('.')) {
      const key = next();
      if (!/^[a-zA-Z][\w]{0,39}$/.test(key)) fail('状態のキーが不正です');
      return Object.hasOwn(state,key) ? state[key] : stateDefaults.get(key) ?? null;
    }
    if (item === 'null') return null;
    if (item === 'true' || item === 'false') return item === 'true';
    if (/^[A-Za-z_][\w-]*$/.test(item)) {
      if (take('(')) {
        requiresInterpreter = true;
        return invoke(item,argumentsUntil(')', () => value(), 12));
      }
      for (let index = scopes.length - 1; index >= 0; index--) {
        if (!scopes[index].has(item)) continue;
        symbolScopes?.[index].get(item)?.references.push(location.end - item.length);
        return scopes[index].get(item);
      }
      // Existing bare style identifiers (e.g. medium) remain strings.
      return item;
    }
    fail('不正な値');
  }
  function binary(operator, left, right) {
    if (operator === '??') return left ?? right;
    if (operator === '==') return left === right;
    if (operator === '!=') return left !== right;
    if (operator === '+' && [left,right].some(value => typeof value === 'string')) {
      const result = String(left) + String(right);
      if (result.length > 4096) fail('文字列は4096文字までです');
      return result;
    }
    if (typeof left !== 'number' || typeof right !== 'number') fail('数値を指定してください');
    switch (operator) {
      case '<': return left < right;
      case '<=': return left <= right;
      case '>': return left > right;
      case '>=': return left >= right;
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return left / right;
      case '%': return left % right;
    }
  }
  function value(minimum = 1) {
    if (++expressionDepth > 32) fail('式の階層が深すぎます');
    try {
      let result = atom();
      while (take('.')) {
        requiresInterpreter = true;
        const key = next();
        if (!result || typeof result !== 'object' || Array.isArray(result) || !Object.hasOwn(result,key)) {
          fail('未定義のレコード項目: ' + key);
        }
        result = result[key];
      }
      for (;;) {
        const operator = peek()?.value;
        const rank = precedence.get(operator);
        if (!rank || rank < minimum) break;
        next();
        result = binary(operator,result,value(rank+1));
        if (typeof result === 'number' && !Number.isFinite(result)) fail('計算結果が範囲外です');
      }
      return result;
    } finally { expressionDepth--; }
  }
  function milkType(item) {
    if (item === null) return null;
    if (Array.isArray(item)) return 'List';
    if (typeof item === 'object') return 'Record';
    if (typeof item === 'number') return Number.isSafeInteger(item) ? 'Int' : 'Float';
    return typeof item === 'boolean' ? 'Bool' : 'String';
  }
  function compatible(type,item) {
    return !type || type === milkType(item) || (type === 'Float' && milkType(item) === 'Int');
  }
  function binding(key) {
    for (let i = bindingScopes.length - 1; i >= 0; i--) {
      if (bindingScopes[i].has(key)) return bindingScopes[i].get(key);
    }
  }
  function validateAssignment(key,value) {
    const target = binding(key);
    if (!target || !compatible(target.type,value)) fail('状態の代入先または型を確認してください: ' + key);
  }
  function readBinding() {
    const declaration = next();
    if (componentDepth && declaration === 'state') fail('コンポーネントの state はビュー側で宣言してください');
    const at = peek();
    const id = next();
    const scope = scopes.at(-1);
    if (!/^[a-z_][a-zA-Z0-9_]*$/.test(id) || scope.has(id) || ['let','var','const','state','computed','if','else','true','false'].includes(id)) fail('変数名が不正か重複しています');
    let type = take(':') ? next() : null;
    if (type && !types.includes(type)) fail('未対応の型: ' + type);
    next('=');
    const initial = value();
    if (!type && declaration === 'state') type = milkType(initial);
    if (!compatible(type,initial)) fail(id + ' の初期値が ' + type + ' と一致しません');
    const input = declaration === 'state' && Object.hasOwn(state,id) ? state[id] : initial;
    if (!compatible(type,input)) fail(id + ' の状態が ' + type + ' と一致しません');
    if (declaration === 'state') bindingScopes.at(-1).set(id,{type,value:input});
    if (declaration === 'state') {
      if (stateDefaults.has(id) || stateDefaults.size >= 32) fail('state の名前の重複または個数の上限');
      stateDefaults.set(id,input);
      if (type) stateTypes.set(id,type);
    }
    scope.set(id,input);
    if (symbols) {
      const symbol = {name:id,kind:declaration,start:at.end-id.length,type:type ?? milkType(initial),references:[]};
      symbols.push(symbol);
      symbolScopes.at(-1).set(id,symbol);
    }
  }
  function applyStyle(style, property, argument) {
    argument = String(argument);
    if (/^\d+$/.test(argument)) argument = argument === '0' ? '0' : argument + 'px';
    if (!/^[#a-zA-Z0-9.%_-]+$/.test(argument)) fail('修飾子の値が不正です');
    Object.assign(style, parseMilk('.modifier { ' + property + ': ' + argument + '; }').modifier);
  }
  function styleBlock() {
    next('Style');
    next('{');
    const start = offset;
    let depth = 1;
    while (offset < source.length && depth) {
      if (source.startsWith('/*',offset)) {
        const end = source.indexOf('*/',offset+2);
        if (end < 0) fail('コメントが閉じていません');
        offset = end + 2;
        continue;
      }
      const char = source[offset++];
      if (char === '{') depth++;
      if (char === '}') depth--;
    }
    if (depth) fail('Style が閉じていません');
    for (const [key,rule] of Object.entries(parseMilk(source.slice(start,offset-1)))) {
      styles[key] = {...styles[key],...rule};
    }
  }
  function htmlBlock(asDocument) {
    const start = source.slice(offset).search(/\S/);
    if (start < 0 || !source.startsWith('"""',offset+start)) fail('Html には三重引用符の文字列を指定してください');
    const from = offset + start + 3;
    const end = source.indexOf('"""',from);
    if (end < 0) fail('HTML 文字列が閉じていません');
    offset = end + 3;
    const html = source.slice(from,end);
    if (asDocument) {
      if (html.length > 48000) fail('HtmlDocument の内容は48,000文字までです');
      return {tag:'HtmlDocument',attrs:{},children:[],html};
    }
    return parseHtml(html,limit);
  }
  const decorations = [];
  function repeat(depth) {
    requiresInterpreter = true;
    next('for');
    const name = next();
    if (!/^[a-z][a-zA-Z0-9_]*$/.test(name)) fail('for の変数名が不正です');
    const indexName = take(',') ? next() : null;
    if (indexName !== null && (!/^[a-z][a-zA-Z0-9_]*$/.test(indexName) || indexName === name)) fail('for の添字名が不正です');
    next('in');
    const items = value();
    if (!Array.isArray(items)) fail('for にはリストを指定してください');
    const start = offset;
    if (!items.length) return skipBlock();
    let content = '';
    for (const [index,item] of items.entries()) {
      offset = start;
      const locals = new Map([[name,item]]);
      if (indexName) locals.set(indexName,index);
      scopes.push(locals);
      symbolScopes?.push(new Map());
      bindingScopes.push(new Map());
      content += block(depth+1);
      scopes.pop();
      symbolScopes?.pop();
      bindingScopes.pop();
    }
    return content;
  }
  function skipBlock() {
    next('{');
    let braces = 1;
    while (braces) {
      const item = next();
      if (item === '{') braces++;
      if (item === '}') braces--;
    }
    return '';
  }
  function block(depth, selected = true) {
    if (depth > 20) fail('ブロックの階層が深すぎます');
    if (!selected) return skipBlock();
    next('{');
    let content = '';
    scopes.push(new Map());
    symbolScopes?.push(new Map());
    bindingScopes.push(new Map());
    while (!take('}')) {
      switch (peek()?.value) {
        case 'Style': styleBlock(); break;
        case 'for': content += repeat(depth); break;
        case 'let': case 'const': case 'state': case 'computed': readBinding(); break;
        case 'if': {
          next('if');
          const condition = value();
          if (typeof condition !== 'boolean') fail('if の条件は真偽値を指定してください');
          content += block(depth+1,condition);
          if (take('else')) content += block(depth+1,!condition);
          break;
        }
        default: content += element(depth);
      }
      take(';');
    }
    scopes.pop();
    symbolScopes?.pop();
    bindingScopes.pop();
    return content;
  }
  function element(depth) {
    limit();
    if (depth > 20) fail('ビューの階層が深すぎます');
    let tag = next();
    if (tag === 'Use') return useComponent(depth);
    let viewName;
    if (tag === 'view' && depth === 0) {
      viewName = next();
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(viewName)) fail('ビュー名が不正です');
      tag = 'View';
    }
    let nativeSchema;
    if (tag === 'Native' || tag === 'Mira') {
      next('.');
      nativeSchema = milkNativeSchema(next());
      if (!nativeSchema) fail('未公開の Native コンポーネント');
      tag = nativeSchema.tag;
    }
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(tag)) fail('不正な要素名');
    let nativeTag = Object.hasOwn(aliases,tag) ? aliases[tag] : tag;
    const attrs = new Map();
    if (viewName) attrs.set('title',viewName);
    const named = new Set();
    const style = {};
    const decoration = {style};
    decorations.push(decoration);
    let content = '';
    let hasText = false;
    const isHtml = tag === 'Html' || tag === 'HtmlDocument';
    if (take('(')) {
      if (isHtml) {
        if (depth === 0) fail('Html は View 内に配置してください');
        decoration.html = htmlBlock(tag === 'HtmlDocument');
        if (tag === 'HtmlDocument' && take(',')) {
          next('title');
          next(':');
          decoration.html.attrs.title = String(value()).slice(0,120);
        }
        next(')');
      } else if (!take(')')) {
        for (;;) {
          const start = offset;
          const item = next();
          if (take(':')) {
            if (!/^[a-z][\w-]*$/.test(item) || named.has(item)) fail('属性名が不正です');
            named.add(item);
            const argument = ['bind','bindLow','bindHigh','bindRecord','bindPosition','bindClip'].includes(item) && take('$') ? next() : value();
            if (['bindPosition','bindClip'].includes(item)) {
              const target=binding(argument);
              const valid=item==='bindPosition' ? ['Int','Float'].includes(target?.type) : target?.type==='String';
              if (nativeTag!=='Timeline' || !valid) fail(item + ' の state を確認してください');
              (decoration.timeline ??= {})[item] = {key:argument,value:target.value,type:target.type};
              requiresInterpreter = true;
            } else if (item === 'bindRecord') {
              const target = binding(argument);
              if (nativeTag !== 'PropertyEditor' || target?.type !== 'Record') fail('bindRecord には Record state を指定してください');
              decoration.record = {key:argument,value:target.value};
              requiresInterpreter = true;
            } else if (['bindLow','bindHigh'].includes(item)) {
              const target=binding(argument);
              if (nativeTag !== 'RangeSlider' || !target || !['Int','Float'].includes(target.type)) {
                fail(item + ' には RangeSlider の数値 state を指定してください');
              }
              decoration[item] = {key:argument,value:target.value,type:target.type};
              requiresInterpreter = true;
            } else if (item === 'data') {
              if (!milkDataTags.has(nativeTag)) fail('この要素では data を使用できません');
              normalizeMilkState({data:argument});
              decoration.data = argument;
              requiresInterpreter = true;
            } else if (item === 'args') {
              if (!['Button','IconButton','NodeEditor'].includes(nativeTag) || milkType(argument) !== 'Record') {
                fail('args は Button・IconButton・NodeEditor にレコードを指定してください');
              }
              normalizeMilkState({args:argument});
              decoration.commandArgs = argument;
              requiresInterpreter = true;
            } else if (item === 'bind') {
              const entry = binding(argument);
              if (!entry || ['List','Record'].includes(entry.type)) fail('bind には単一値の state を指定してください');
              decoration.binding = {key:argument,type:entry.type};
              attrs.set('value',String(entry.value ?? ''));
            } else if (['Stack','Row','Grid'].includes(nativeTag) && ['spacing','alignment'].includes(item)) {
              applyStyle(style,modifiers[item],argument);
            } else {
              if (item === 'value') decoration.updateValue = argument;
              attrs.set(item,String(argument));
            }
          } else {
            offset = start;
            if (hasText || !textElements.has(nativeTag)) fail('テキスト引数を指定できません');
            hasText = true;
            content = escape(String(value()));
          }
          if (!take(',')) break;
        }
        next(')');
      }
    }
    if (isHtml && !decoration.html) fail('Html の内容が必要です');
    if (nativeSchema) {
      const mode = attrs.get('mode') ?? 'independent';
      if (mode !== 'independent') fail('Native の対応モードは independent です');
      attrs.delete('mode');
      const appearance = {};
      const slotStart = decorations.length;
      if (take('{')) {
        while (!take('}')) {
          const operation = next();
          const slot = operation === 'reset' ? null : next();
          const rule = {};
          if (['replace','prepend','append'].includes(operation)) {
            if (!Object.hasOwn(nativeSchema.structure,slot) || !nativeSchema.structure[slot].includes(operation)) fail('編集できない Native スロットです');
            decorations.push({style:{}});
            content += '<NativeSlot id="' + operation + '-' + slot + '">' + block(depth+1) + '</NativeSlot>';
            take(';');
            continue;
          }
          if (operation === 'modify') {
            next('{');
            while (!take('}')) {
              next('.');
              const modifier = next();
              if (!['height','cornerRadius'].includes(modifier)) fail('Native の変更対象は高さと角丸です');
              next('(');
              applyStyle(rule,modifiers[modifier],value());
              next(')');
              take(';');
            }
          }
          applyMilkNativeEdit(appearance,nativeSchema,operation,slot,rule);
          if (operation === 'reset') { content=''; decorations.length=slotStart; }
          take(';');
        }
      }
      decoration.appearance = appearance;
    }
    if (['Button','IconButton'].includes(nativeTag) && peek()?.value === '{') {
      next('{');
      const patch = new Map();
      do {
        const key = next();
        const operation = next();
        if (!['=','+=','-='].includes(operation) || !binding(key)) fail('ボタンでは state に代入してください');
        const start = offset;
        const operand = value();
        const end = offset;
        const updated = operation === '=' ? operand : binary(operation[0],binding(key).value,operand);
        normalizeMilkState({[key]:updated});
        validateAssignment(key,updated);
        if (patch.has(key)) fail('同じボタン内で state を重複代入できません: ' + key);
        patch.set(key,updated);
        if (patch.size === 1) {
          const lexical = Object.fromEntries(scopes.flatMap(scope=>[...scope]));
          const keys = bindingScopes.flatMap(scope=>[...scope.keys()]);
          decoration.localUpdate = {key,value:updated};
          try {
            decoration.javascript = {key,operation,javascript:milkJavaScriptExpression(source.slice(start,end),keys,lexical)};
          } catch { /* Existing views keep using the native evaluator. */ }
        }
      } while (take(';') && peek()?.value !== '}');
      next('}');
      if (patch.size > 1) {
        requiresInterpreter = true;
        decoration.localUpdate = {patch:Object.fromEntries(patch)};
        delete decoration.javascript;
      }
    }
    if (!isHtml && peek()?.value === '{') {
      content += block(depth+1);
    }
    while (take('.')) {
      const method = next();
      if (!Object.hasOwn(modifiers,method)) fail('未対応の修飾子: ' + method);
      next('(');
      const argument = value();
      next(')');
      applyStyle(style,modifiers[method],argument);
    }
    if (nativeTag === 'NodePort') {
      const direction = attrs.get('direction');
      if (!['input','output'].includes(direction)) fail('NodePort には direction: "input" または "output" を指定してください');
      nativeTag = direction === 'input' ? 'InputPort' : 'OutputPort';
      attrs.delete('direction');
    }
    if (nativeTag === 'RangeSlider' && (!decoration.bindLow || !decoration.bindHigh ||
        decoration.bindLow.key === decoration.bindHigh.key || decoration.bindLow.value > decoration.bindHigh.value)) {
      fail('RangeSlider の bindLow と bindHigh を確認してください');
    }
    const outputTag = isHtml ? 'Text' : nativeTag;
    if (attrs.has('set')) {
      const key = attrs.get('set');
      if (!['Button','IconButton'].includes(nativeTag) || !binding(key) || !attrs.has('value')) fail('set には宣言済み state と value を指定してください');
      validateAssignment(key,decoration.updateValue);
      decoration.localUpdate = {key,value:decoration.updateValue};
    }
    if (decoration.commandArgs && (!attrs.has('action') || decoration.localUpdate)) {
      fail('args には拡張コマンドを指定し、ローカルの state 更新はハンドラーから返してください');
    }
    if (nativeTag === 'PropertyEditor' && !decoration.record) fail('PropertyEditor には bindRecord が必要です');
    if (attrs.has('history') && (attrs.has('action') || attrs.has('picker') || decoration.localUpdate)) {
      fail('履歴ボタンは他のアクションを持てません');
    }
    if (attrs.has('picker') && (!attrs.has('action') || decoration.localUpdate)) {
      fail('picker には拡張コマンドを指定してください');
    }
    const pairs = [...attrs].map(([key,val])=>' '+key+'="'+escape(val)+'"').join('');
    return '<'+outputTag+pairs+'>'+content+'</'+outputTag+'>';
  }
  while (take('import')) {
    const name = next();
    if (name === 'Mira' && take('.')) { next('UI'); next('as'); next('Native'); }
    else if (!['Mira','Sway','Milk'].includes(name)) fail('未対応の import: ' + name);
    take(';');
  }
  while (['Style','let','const','state','computed','fn','component'].includes(peek()?.value)) {
    if (peek().value === 'Style') styleBlock();
    else if (peek().value === 'fn') readFunction();
    else if (peek().value === 'component') readComponent();
    else readBinding();
    take(';');
  }
  const markup = element(0);
  while (peek()?.value === 'Style') styleBlock();
  if (peek()) fail('ビューの後に余分な記述があります');
  const tree = parseMuil(markup,commands);
  let cursor = 0;
  function apply(node) {
    if (typeof node === 'string') return node;
    const decoration = decorations[cursor++];
    const result = decoration.html ?? node;
    if (decoration.timeline) result.timeline = decoration.timeline;
    if (decoration.record) result.record = decoration.record;
    if (decoration.binding) result.binding = decoration.binding;
    if (decoration.bindLow) result.range = {low:decoration.bindLow,high:decoration.bindHigh};
    if (decoration.localUpdate) result.localUpdate = decoration.localUpdate;
    if (decoration.commandArgs) result.commandArgs = decoration.commandArgs;
    if (Object.hasOwn(decoration,'data')) result.data = decoration.data;
    if (decoration.javascript) result.javascript = decoration.javascript;
    if (decoration.appearance) result.appearance = decoration.appearance;
    if (Object.keys(decoration.style).length) result.style = decoration.style;
    if (!decoration.html) result.children = result.children.map(apply);
    return result;
  }
  return {tree:apply(tree),styles,state:normalizeMilkState(Object.fromEntries(stateDefaults)),types:Object.fromEntries(stateTypes),...(requiresInterpreter && {requiresInterpreter:true})};
}
