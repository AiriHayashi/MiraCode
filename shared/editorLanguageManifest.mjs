const identifier = /^[a-z][a-z0-9-]{0,39}$/;
const tokenKinds = new Set(['keyword', 'type', 'function', 'constant', 'property', 'operator', 'delimiter']);
const presets = new Set(['doubleStrings', 'singleStrings', 'numbers', 'hexColors', 'propertyBeforeColon']);

function strings(value, limit, valid) {
  if (!Array.isArray(value) || value.length > limit || value.some(item => typeof item !== 'string' || !valid(item))) {
    throw Error('Invalid editor language definition');
  }
  return [...new Set(value)];
}

export function validateEditorLanguages(value = []) {
  if (!Array.isArray(value) || value.length > 16) throw Error('Invalid editor languages');
  const ids = new Set();
  return value.map(language => {
    if (typeof language?.id !== 'string' || !identifier.test(language.id) || ids.has(language.id) ||
        typeof language.name !== 'string' || !language.name.trim() || language.name.length > 80) {
      throw Error('Invalid editor language ID or name');
    }
    ids.add(language.id);
    const extensions = strings(language.extensions, 24, item => /^\.[a-z0-9][a-z0-9._+-]{0,29}$/.test(item));
    if (!extensions.length) throw Error('Editor language requires a file extension');
    const tokens = language.tokens ?? {};
    if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) throw Error('Invalid editor language tokens');
    return {
      id: language.id, name: language.name, extensions,
      lineComments: strings(language.lineComments ?? [], 6, item => /^[^\w\s]{1,8}$/.test(item)),
      presets: strings(language.presets ?? [], 8, item => presets.has(item)),
      tokens: Object.fromEntries(Object.entries(tokens).map(([kind, values]) => {
        if (!tokenKinds.has(kind)) throw Error('Invalid editor language token kind');
        return [kind, strings(values, 250, item => item.length > 0 && item.length <= 80 && !/[\s\x00-\x1f]/.test(item))];
      })),
      completions: strings(language.completions ?? [], 250, item => item.length > 0 && item.length <= 80 && !/[\r\n\x00-\x1f]/.test(item)),
    };
  });
}
