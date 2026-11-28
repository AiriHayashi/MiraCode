import {swaySourceExtensions} from '../shared/swayFiles.mjs';
import {milkSymbols,swayDeclarations} from '../shared/milkLanguage.mjs';

export function registerMilkLanguage(monaco) {
  if (monaco.languages.getLanguages().some(entry => entry.id === 'sway')) return;
  monaco.languages.register({id:'sway',extensions:swaySourceExtensions,aliases:['Sway','sway']});
  monaco.languages.setMonarchTokensProvider('sway',{tokenizer:{root:[
    [/\/\/.*$/,'comment'],
    [/"(?:\\.|[^"\\])*"/,'string'],
    [/\b(?:view|state|computed|let|const|if|else|import|fn|component|for|in|true|false|null)\b/,'keyword'],
    [/\b(?:Int|Float|Bool|String)\b/,'type'],
    [/\b[A-Z][\w]*\b/,'type'],
    [/\b\d+(?:\.\d+)?\b/,'number'],
  ]}});
  monaco.languages.registerDocumentSymbolProvider('sway',{
    provideDocumentSymbols(model) {
      return swayDeclarations(model.getValue()).map(({name,kind,line,character})=>{
        const range = new monaco.Range(line+1,character+1,line+1,character+name.length+1);
        return {name,detail:kind,kind:kind === 'view' ? monaco.languages.SymbolKind.Class : monaco.languages.SymbolKind.Variable,
          range,selectionRange:range,tags:[]};
      });
    },
  });
  monaco.languages.registerCompletionItemProvider('sway',{
    provideCompletionItems(model,position) {
      const word = model.getWordUntilPosition(position);
      const range = {startLineNumber:position.lineNumber,endLineNumber:position.lineNumber,
        startColumn:word.startColumn,endColumn:word.endColumn};
      const bindings = swayDeclarations(model.getValue()).filter(item=>item.kind !== "view" && item.line < position.lineNumber);
      const labels = new Set([...milkSymbols,...bindings.map(item=>item.name)]);
      return {suggestions:[...labels].map(label=>({label,kind:monaco.languages.CompletionItemKind.Keyword,insertText:label,range}))};
    },
  });
}
