import fs from 'node:fs/promises';
import path from 'node:path';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { fingerprint, payload } from '../src/main/extensionSignature.mjs';

const [directory, keyPath] = process.argv.slice(2);
if (!directory || !keyPath) throw Error('使い方: node tools/sign-extension.mjs PACKAGE_DIR PRIVATE_KEY');
const folder = path.resolve(directory);
const privateKeyPath = path.resolve(keyPath);
if (privateKeyPath === folder || privateKeyPath.startsWith(folder + path.sep)) throw Error('秘密鍵はパッケージの外に置いてください');
const privateKey = createPrivateKey(await fs.readFile(privateKeyPath));
if (privateKey.asymmetricKeyType !== 'ed25519') throw Error('Ed25519 の秘密鍵を指定してください');
const publicKey = createPublicKey(privateKey);
const signature = sign(null, await payload(folder), privateKey).toString('base64');
await fs.writeFile(path.join(folder,'signature.json'), JSON.stringify({
  algorithm:'Ed25519', publicKey:publicKey.export({type:'spki',format:'pem'}), signature,
}, null, 2) + '\n');
console.log(fingerprint(publicKey));
