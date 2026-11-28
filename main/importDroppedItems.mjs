import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';

async function copyItem(source, destination) {
  const info = await fs.lstat(source);
  if (info.isFile()) {
    await fs.copyFile(source,destination,constants.COPYFILE_EXCL);
    return;
  }
  if (!info.isDirectory()) throw Error('シンボリックリンクや特殊ファイルは追加できません。');
  await fs.mkdir(destination);
  try {
    for (const name of await fs.readdir(source)) {
      if (name.toLowerCase() === '.git') continue;
      await copyItem(path.join(source,name),path.join(destination,name));
    }
  } catch (error) {
    if (error.code === 'EEXIST') error.code = 'MIRA_NESTED_CONFLICT';
    await fs.rm(destination,{recursive:true,force:true});
    throw error;
  }
}

export async function importDroppedItems(directory,sources) {
  if (!Array.isArray(sources) || !sources.length || sources.length > 100 ||
      sources.some(item=>typeof item!=='string' || !path.isAbsolute(item) || item.includes('\0'))) {
    throw Error('追加するファイルを確認してください。');
  }
  const target = await fs.realpath(directory);
  const failures = [];
  let copied = 0;
  for (const source of new Set(sources)) {
    const name = path.basename(source);
    try {
      const real = await fs.realpath(source);
      if (!name || name === '.' || name === '..' || name.toLowerCase() === '.git' ||
          target === real || target.startsWith(real + path.sep)) throw Error('この場所には追加できません。');
      const destination = path.join(target,name);
      if (destination === real) throw Error('すでにこの場所にあります。');
      await copyItem(source,destination);
      copied++;
    } catch (error) {
      failures.push(name + '：' + (error.code === 'EEXIST' ? '同名の項目があります。' : error.message));
    }
  }
  return {copied,failures};
}
