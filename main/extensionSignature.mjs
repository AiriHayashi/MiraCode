import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';

const hash = data => createHash('sha256').update(data).digest('hex');
export const fingerprint = key => hash(key.export({ type: 'spki', format: 'der' }));

export async function payload(directory) {
  const files = [];
  async function visit(prefix) {
    for (const entry of await fs.readdir(path.join(directory, prefix), {withFileTypes:true})) {
      const relative = prefix ? prefix + '/' + entry.name : entry.name;
      if (relative === 'signature.json') continue;
      if (entry.isDirectory()) await visit(relative);
      else if (entry.isFile()) files.push([relative, hash(await fs.readFile(path.join(directory, relative)))]);
      else throw Error('署名対象には通常のファイルだけを使用してください');
    }
  }
  await visit('');
  files.sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return Buffer.from(JSON.stringify({format:'mira-signature-v1',files}));
}

export async function validateSignature(directory, trustDir) {
  let raw;
  try { raw = await fs.readFile(path.join(directory,'signature.json'),'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const signature = JSON.parse(raw);
  if (signature?.algorithm !== 'Ed25519' || typeof signature.publicKey !== 'string' ||
      typeof signature.signature !== 'string' || signature.signature.length !== 88) throw Error('署名形式が不正です');
  const key = createPublicKey(signature.publicKey);
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, await payload(directory), key, Buffer.from(signature.signature,'base64'))) {
    throw Error('拡張機能の署名が一致しません');
  }
  const id = fingerprint(key);
  {
    const trusted = await fs.readFile(path.join(trustDir,id+'.pem'),'utf8').catch(error => {
      if (error.code === 'ENOENT') throw Error('署名者の公開鍵を拡張機能設定で登録してください: ' + id);
      throw error;
    });
    if (fingerprint(createPublicKey(trusted)) !== id) throw Error('登録済みの公開鍵が一致しません');
  }
  return id;
}
