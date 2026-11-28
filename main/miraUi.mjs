const name = /^[a-z][\w.-]{0,79}$/i;
const fail = message => { throw Error('Mira UI: ' + message); };

export function validateViews(raw) {
  const views = raw.contributes?.views ?? [];
  if (!Array.isArray(views) || views.length > 8 || (views.length && !['restricted-v1','node-v1','web-v1'].includes(raw.runtime))) fail('views には 対応する拡張ランタイムが必要です');
  const knownLocations = ['editor', 'split', 'sidebar', 'floating', 'window', 'inline', 'panel'];
  const clean = views.map(view => {
    const locations = view?.locations ?? (view?.slot === 'panel' ? ['panel', 'editor'] : [view?.slot]);
    if (!Array.isArray(locations)) fail('locations は配列を指定してください');
    const slot = view?.defaultLocation ?? view?.slot ?? locations[0];
    const file = view?.file ?? view?.entry;
    if (!view || typeof view.id !== 'string' || !name.test(view.id) ||
      typeof view.title !== 'string' || !view.title.trim() || view.title.length > 100 ||
      (typeof file !== 'string' || !file.toLowerCase().endsWith('.html')) || !Array.isArray(locations) || !locations.length ||
      locations.length > knownLocations.length || new Set(locations).size !== locations.length ||
      locations.some(location => !knownLocations.includes(location)) || !locations.includes(slot) ||
      ['multipleInstances', 'restoreSession'].some(flag => view[flag] !== undefined && typeof view[flag] !== 'boolean')) fail('ビュー定義が不正です');
    const size = (value, fallback, min, max) => {
      if (value === undefined) return fallback;
      if (!Number.isInteger(value) || value < min || value > max) fail('ウィンドウサイズが範囲外です');
      return value;
    };
    const validList = (value,pattern) => Array.isArray(value) && value.length <= 16 &&
      value.every(item=>typeof item === 'string' && pattern.test(item)) && new Set(value).size === value.length;
    const commands = view.commands ?? [];
    const services = view.services ?? [];
    if (!validList(commands,/^[a-zA-Z][\w.-]{1,99}$/) ||
        !validList(services,/^[a-z][\w.-]{1,79}\/[a-z][\w.-]{1,63}$/)) fail('Invalid view permissions');
    const supported = locations.filter(location => location !== 'floating');
    if (!supported.length) supported.push('editor');
    return {id:view.id,title:view.title,slot:slot === 'floating' ? supported[0] : slot,file,locations:supported,commands,services,
      multipleInstances:view.multipleInstances === true,restoreSession:view.restoreSession === true,
      width:size(view.width,700,400,1200),height:size(view.height,520,300,900)};
  });
  if (new Set(clean.map(view=>view.id)).size !== clean.length) fail('ビュー ID が重複しています');
  return clean;
}

export function validateCustomEditors(raw, views) {
  const editors = raw.contributes?.customEditors ?? [];
  if (!Array.isArray(editors) || editors.length > 12) fail('customEditors の定義が不正です');
  const ids = new Set();
  return editors.map(editor => {
    const { view, extensions, default: isDefault = false, documentAccess = false } = editor ?? {};
    if (ids.has(view) || !views.some(candidate => candidate.id === view && candidate.locations.includes('editor')) ||
        typeof isDefault !== 'boolean' || typeof documentAccess !== 'boolean' || !Array.isArray(extensions) || extensions.length < 1 || extensions.length > 12 ||
        extensions.some(ext => typeof ext !== 'string' || !/^\.[a-z0-9][a-z0-9_-]{0,19}$/i.test(ext))) fail('独自ファイルエディターの定義が不正です');
    ids.add(view);
    return { view, extensions: [...new Set(extensions.map(ext => ext.toLowerCase()))], default: isDefault, documentAccess };
  });
}
