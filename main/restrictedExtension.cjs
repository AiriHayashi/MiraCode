const { create } = require('./vendor/quickjs.cjs');

exports.activateRestricted = async (source, commands) => {
  const engine = await create();
  const runtime = engine.newRuntime();
  runtime.setMemoryLimit(16 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  let deadline = 0;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const ctx = runtime.newContext();

  function evaluate(code) {
    deadline = Date.now() + 600;
    const result = ctx.evalCode(code);
    if (result.error) {
      result.error.dispose();
      throw Error('制限付き拡張機能の実行に失敗しました（例外または実行制限）。');
    }
    try {
      const value = ctx.getString(result.value);
      if (value.length > 1000000) throw Error('拡張機能の出力が大きすぎます。');
      return value;
    } finally {
      result.value.dispose();
    }
  }

  evaluate(`globalThis.miraDispatch = (() => {
    const handlers = new Map();
    const allowed = new Set(${JSON.stringify(commands)});
    const api = Object.freeze({ commands: Object.freeze({
      registerCommand(id, handler) {
        if (!allowed.has(id) || typeof handler !== 'function') throw new Error('Invalid command');
        handlers.set(id, handler);
      }
    }), views: Object.freeze({
      open(id, {location} = {}) { return {miraOpenView: {id, location}}; },
      move(id, location) { return {miraViewAction: {action:'move', id, location}}; },
      focus(id) { return {miraViewAction: {action:'focus', id}}; },
      saveState(id, state) { return {miraViewAction: {action:'saveState', id, state}}; },
      restoreState(input) { return input?.viewState ?? null; }
    }), editors: Object.freeze({
      read(input) { return input?.document?.content ?? null; },
      write(content) { return {miraDocumentEdit: {content}}; }
    }) });
    const module = { exports: {} };
    const stringify = JSON.stringify;
    const parse = JSON.parse;
    ((module, exports) => { ${source}\n })(module, module.exports);
    module.exports.activate(api);
    return (id, json) => {
      const handler = handlers.get(id);
      if (!handler) throw new Error('Missing handler');
      const result = handler(parse(json));
      if (result && typeof result.then === 'function') throw new Error('Use a synchronous handler');
      return stringify(result ?? null);
    };
  })(); ''`);
  return (command, input) => {
    const json = JSON.stringify(input ?? null);
    if (json.length > 200000) throw Error('拡張機能への入力が大きすぎます。');
    return JSON.parse(evaluate(`miraDispatch(${JSON.stringify(command)}, ${JSON.stringify(json)})`));
  };
};
