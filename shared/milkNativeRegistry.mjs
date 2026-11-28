// Public slots only. Host internals and existing core instances are not addressable.
const registry = Object.freeze({
  Editor: {tag:'CodeEditor',visible:{},styled:{},structure:{}},
  FileTree: {tag:'NativeFileTree',visible:{Header:'hideHeader',FileIcon:'hideFileIcon'},styled:{FileRow:'fileRow'},structure:{Header:['replace'],Content:['prepend','append']}},
  Console: {tag:'NativeConsole',visible:{Header:'hideHeader',Filters:'hideFilters'},styled:{Content:'content'},structure:{Header:['replace'],Content:['prepend','append']}},
});
export function milkNativeSchema(name) {
  return Object.hasOwn(registry,name) ? registry[name] : null;
}
export function applyMilkNativeEdit(appearance,schema,operation,slot,rule) {
  if (operation === 'reset') {
    for (const key of Object.keys(appearance)) delete appearance[key];
    return;
  }
  if (['hide','show','remove'].includes(operation) && Object.hasOwn(schema.visible,slot)) {
    appearance[schema.visible[slot]] = operation !== 'show';
    return;
  }
  if (operation === 'modify' && Object.hasOwn(schema.styled,slot)) {
    const key = schema.styled[slot];
    appearance[key] = {...appearance[key],...rule};
    return;
  }
  throw Error('Milk: 公開されていない Native UI 編集: ' + slot);
}
