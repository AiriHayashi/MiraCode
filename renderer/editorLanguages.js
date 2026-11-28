const registrations = new WeakMap();

export function contributedLanguage(filename, definitions) {
  const name = filename.toLowerCase();
  let match;
  let length = 0;
  for (const definition of definitions) {
    for (const extension of definition.extensions) {
      if (extension.length > length && name.endsWith(extension)) {
        match = definition;
        length = extension.length;
      }
    }
  }
  return match?.id;
}

const escapeLiteral = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('@', '\\x40');
const patterns = {
  doubleStrings: [/"(?:\\.|[^"\\])*"/, 'string'],
  singleStrings: [/'(?:\\.|[^'\\])*'/, 'string'],
  numbers: [/\b\d+(?:\.\d+)?\b/, 'number'],
  hexColors: [/#(?:[a-fA-F0-9]{6})\b/, 'number'],
  propertyBeforeColon: [/[A-Za-z_][\w-]*(?=\s*:)/, 'property'],
};

export function registerEditorLanguages(monaco, definitions) {
  let installed = registrations.get(monaco);
  if (!installed) {
    installed = new Map();
    registrations.set(monaco, installed);
  }
  const current = new Map(definitions.map(definition => [definition.id, definition]));
  for (const [id, entry] of installed) {
    if (entry.signature === JSON.stringify(current.get(id))) continue;
    for (const disposable of entry.disposables) disposable.dispose();
    installed.delete(id);
  }
  for (const definition of definitions) {
    const {id, name, lineComments, presets, tokens, completions} = definition;
    if (installed.has(id)) continue;
    if (!monaco.languages.getLanguages().some(language => language.id === id)) {
      monaco.languages.register({id, aliases: [name]});
    }
    const literalRules = Object.entries(tokens).flatMap(([kind, values]) =>
      values.map(value => [value, kind])).sort(([a], [b]) => b.length - a.length).map(([value, kind]) => [
      new RegExp((/^\w/.test(value) ? '\\b' : '') + escapeLiteral(value) + (/\w$/.test(value) ? '(?![\\w-])' : '')), kind,
    ]);
    const root = [
      ...presets.filter(name => name === 'hexColors').map(name => patterns[name]),
      ...[...lineComments].sort((a, b) => b.length - a.length).map(marker => [new RegExp(escapeLiteral(marker) + '.*$'), 'comment']),
      ...presets.filter(name => name.endsWith('Strings')).map(name => patterns[name]),
      ...literalRules,
      ...presets.filter(name => !name.endsWith('Strings') && name !== 'hexColors').map(name => patterns[name]),
      [/[A-Za-z_][\w-]*/, 'identifier'],
    ];
    const disposables = [monaco.languages.setMonarchTokensProvider(id, {tokenizer: {root}})];
    if (lineComments.length) disposables.push(monaco.languages.setLanguageConfiguration(id, {comments: {lineComment: lineComments[0]}}));
    if (completions.length) disposables.push(monaco.languages.registerCompletionItemProvider(id, {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
        return {suggestions: completions.map(label => ({
          label, kind: monaco.languages.CompletionItemKind.Text, insertText: label, range,
        }))};
      },
    }));
    installed.set(id, {signature: JSON.stringify(definition), disposables});
  }
}
