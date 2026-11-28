const failure = () => { throw new Error('宣言型拡張機能の定義が不正です'); };
const identifier = /^[a-z][a-z0-9.-]{0,63}$/;
const text = (value, max = 120) => typeof value === 'string' && value.trim() && value.length <= max;
const validId = value => typeof value === 'string' && identifier.test(value);

export function validateDeclarative(raw) {
  if (raw?.runtime !== 'declarative-v1' || raw.main !== undefined ||
      typeof raw.id !== 'string' || !/^[a-z][a-z0-9-]{1,39}\.[a-z][a-z0-9-]{1,39}$/.test(raw.id) || raw.id === 'state.json' ||
      !text(raw.name) || !text(raw.version, 32)) failure();
  const permissions = raw.permissions ?? [];
  if (!Array.isArray(permissions) || permissions.some(value => value !== 'window.messages')) failure();
  const { panels, statusItems = [], decorations = [] } = raw.contributes ?? {};
  if (!Array.isArray(panels) || !panels.length || panels.length > 6 ||
      !Array.isArray(statusItems) || statusItems.length > 4 || !Array.isArray(decorations) || decorations.length > 12) failure();
  const cleanPanels = panels.map(panel => {
    if (!validId(panel?.id) || !text(panel.title) || !Array.isArray(panel.nodes) || panel.nodes.length > 24) failure();
    const slot = panel.slot ?? 'bottom';
    if (!['bottom', 'sidebar'].includes(slot)) failure();
    const nodes = panel.nodes.map(node => {
      if (!node || !validId(node.id)) failure();
      const { id, type } = node;
      if (type === 'text' && text(node.text, 1200)) return { id, type, text: node.text };
      if (type === 'list' && Array.isArray(node.items) && node.items.length <= 24 &&
          node.items.every(value => text(value, 300))) return { id, type, items: node.items };
      if (type === 'input' && text(node.label)) return { id, type, label: node.label };
      if (type === 'button' && text(node.label)) {
        if (node.action === 'count' && validId(node.input)) return { id, type, label: node.label, action: node.action, input: node.input };
        if (node.action === 'notify' && permissions.includes('window.messages') && text(node.message, 500)) {
          return { id, type, label: node.label, action: node.action, message: node.message };
        }
      }
      failure();
    });
    if (new Set(nodes.map(node => node.id)).size !== nodes.length ||
        nodes.some(node => node.action === 'count' && !nodes.some(input => input.type === 'input' && input.id === node.input))) failure();
    return { id: panel.id, title: panel.title, slot, nodes };
  });
  if (new Set(cleanPanels.map(panel => panel.id)).size !== cleanPanels.length) failure();
  const cleanStatus = statusItems.map(item => {
    if (!text(item?.label, 40) || !cleanPanels.some(panel => panel.id === item.panel)) failure();
    return { label: item.label, panel: item.panel };
  });
  const cleanDecorations = decorations.map(item => {
    if (typeof item?.suffix !== 'string' || !/^\.[a-z0-9]{1,16}$/i.test(item.suffix) ||
        !Number.isInteger(item.line) || item.line < 1 || item.line > 100000 ||
        !['note','warning'].includes(item.style) || !text(item.label,160)) failure();
    return { suffix:item.suffix.toLowerCase(), line:item.line, style:item.style, label:item.label };
  });
  return { id:raw.id, name:raw.name, version:raw.version, runtime:raw.runtime, permissions,
    contributes:{ panels:cleanPanels, statusItems:cleanStatus, decorations:cleanDecorations } };
}
