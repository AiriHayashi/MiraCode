import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function createProjectMemory(getDirectory) {
  let queue = Promise.resolve();
  const filename = () => path.join(getDirectory(), 'project-memory.json');

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename(), 'utf8'));
      return Array.isArray(data) ? data.filter(item => typeof item?.root === 'string' && path.isAbsolute(item.root)) : [];
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
      throw error;
    }
  }

  function update(root, change) {
    const operation = queue.then(async () => {
      const all = await read();
      const current = all.find(item => item.root === root) ?? { root, openedAt: 0, files: [] };
      const next = [change(current), ...all.filter(item => item.root !== root)].filter(Boolean)
        .sort((a, b) => b.openedAt - a.openedAt).slice(0, 40);
      const file = filename();
      const temporary = file + '.' + randomUUID() + '.tmp';
      await fs.mkdir(path.dirname(file), { recursive: true });
      try {
        await fs.writeFile(temporary, JSON.stringify(next), { flag: 'wx', mode: 0o600 });
        await fs.rename(temporary, file);
      } finally {
        await fs.rm(temporary, { force: true });
      }
    });
    queue = operation.catch(() => {});
    return operation;
  }

  return {
    async list() {
      await queue;
      return read();
    },
    forget: root => update(root, () => null),
    touch: root => update(root, item => ({ ...item, openedAt: Date.now() })),
    remember: (root, relative) => update(root, item => {
      const files = Array.isArray(item.files) ? item.files : [];
      const previous = files.find(file => file?.path === relative);
      const entry = { path: relative, count: (Number(previous?.count) || 0) + 1 };
      return { ...item, files: [entry, ...files.filter(file => file?.path !== relative)].slice(0, 80) };
    }),
  };
}
