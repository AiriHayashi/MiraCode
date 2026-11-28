function literal(value) { return JSON.stringify(value); }

// Input is a slice already consumed by the Milk expression parser.
export function milkJavaScriptExpression(source, stateKeys, lexical) {
  const pattern = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\r\n]|\\.)*"|\d+(?:\.\d+)?|[A-Za-z_][\w-]*|\?\?|==|!=|<=|>=|[.()+*/%<>!-]|\s+/gy;
  const tokens = [];
  while (pattern.lastIndex < source.length) {
    const match = pattern.exec(source);
    if (!match) throw Error('Milk: JavaScript 出力で未対応の式です');
    if (!/^(?:\s|\/\/|\/\*)/.test(match[0])) tokens.push(match[0]);
  }
  const result=[];
  for (let index=0;index<tokens.length;index++) {
    const item=tokens[index];
    if (item === 'state' && tokens[index+1] === '.') {
      const key=tokens[index+2];
      result.push(`(Object.hasOwn(state,${literal(key)}) ? state[${literal(key)}] : ${literal(lexical[key] ?? null)})`);
      index+=2;
    } else if (item === '.') {
      result.push(literal(tokens[++index]));
    } else if (['true','false','null'].includes(item)) result.push(item);
    else if (item.startsWith('"')) result.push(literal(JSON.parse(item)));
    else if (/^\d/.test(item)) result.push(literal(Number(item)));
    else if (/^[A-Za-z_]/.test(item)) {
      result.push(stateKeys.includes(item)
        ? `state[${literal(item)}]`
        : literal(Object.hasOwn(lexical,item) ? lexical[item] : item));
    } else result.push(item === '==' ? '===' : item === '!=' ? '!==' : item);
  }
  return result.join(' ');
}

export function emitMilkJavaScript(view) {
  if (view.requiresInterpreter) throw Error("このビューはSwayの実行エンジンが必要です。compile を使用してください");
  const actions=[];
  function visit(node,path) {
    if (typeof node === 'string') return;
    if (node.javascript?.javascript) actions.push([path.join('.'),node.javascript]);
    node.children.forEach((child,index)=>visit(child,[...path,index]));
  }
  visit(view.tree,[]);
  const lines=actions.map(([name,{key,javascript,operation}]) => {
    const expr = operation === '=' ? javascript : `(state[${literal(key)}] ${operation[0]} (${javascript}))`;
    return `  ${literal(name)}: (input = {}) => { const state = {...descriptor.state,...input}; const value = (${expr}); return assign(state,${literal(key)},value); }`;
  });
  return 'const descriptor = '+JSON.stringify(view,null,2)+';\nexport default descriptor;\n'+
    'function assign(state,key,value) { const type = descriptor.types?.[key]; const valid = type === "Int" ? Number.isSafeInteger(value) : type === "Float" ? Number.isFinite(value) : type === "Bool" ? typeof value === "boolean" : type === "String" ? typeof value === "string" : value === null || ["string","boolean"].includes(typeof value) || Number.isFinite(value); if (!valid) throw new TypeError("Invalid Milk state: "+key); return {...state,[key]:value}; }\n'+
    'export const actions = Object.freeze({\n'+lines.join(',\n')+'\n});\n';
}
