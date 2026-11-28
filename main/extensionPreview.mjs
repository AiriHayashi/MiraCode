import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const maxManifest = 64 * 1024;

function parseManifest(source) {
  let value;
  try { value = JSON.parse(source); }
  catch { throw new Error('拡張機能の manifest.json を読み取れません'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('マニフェストの形式が不正です');
  return JSON.stringify(value, null, 2);
}

export async function previewExtension(file) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 15 * 1024 * 1024) throw new Error('プレビューは15MB以下の拡張機能に対応しています');
    const header = Buffer.alloc(4);
    await handle.read(header, 0, 4, 0);
    if (!header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
      if (stat.size > maxManifest) throw new Error('マニフェストは64KB以下にしてください');
      return { kind: 'extension-package', manifest: parseManifest(await handle.readFile('utf8')), entries: [] };
    }
  } finally { await handle.close(); }

  let entries;
  let source;
  try {
    const listing = await exec('unzip', ['-Z', '-1', file], { timeout: 5000, maxBuffer: 256 * 1024 });
    entries = listing.stdout.split(/\r?\n/).filter(Boolean);
    if (entries.length > 250 || entries.filter(name => name === 'manifest.json').length !== 1) {
      throw new Error('invalid archive structure');
    }
    ({ stdout: source } = await exec('unzip', ['-p', file, 'manifest.json'], { timeout: 5000, maxBuffer: maxManifest }));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('ZIP形式の拡張機能を開くには unzip が必要です');
    throw new Error('拡張機能ZIPの直下にある manifest.json を読み取れません');
  }
  return { kind: 'extension-package', manifest: parseManifest(source), entries };
}
