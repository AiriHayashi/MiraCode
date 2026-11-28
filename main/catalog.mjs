const releaseHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);

export function catalogUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('カタログの HTTPS URL を入力してください');
  return url;
}

export function releaseAsset(entry) {
  const url = catalogUrl(entry?.url);
  const file = url.pathname.split('/').at(-1);
  const validFile = entry.kind === 'theme' ? /\.(?:swaystyle|mira)$/i.test(file)
    : entry.kind === 'extension' && file.endsWith('.miraext');
  if (!validFile || url.origin !== 'https://github.com' || url.search ||
      !/^\/[\w.-]+\/[\w.-]+\/releases\/(?:download\/[^/]+|latest\/download)\/[\w.-]+$/.test(url.pathname)) throw new Error('GitHub Releases の配布ファイルを指定してください');
  return { url, file, limit: entry.kind === 'theme' ? 65536 : 15 * 1024 * 1024 };
}

async function download(url, limit, allowedHosts, request = fetch) {
  const signal = AbortSignal.timeout(25000);
  for (let count = 0; count < 5; count++) {
    const response = await request(url, { redirect: 'manual', signal });
    if (allowedHosts && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = catalogUrl(new URL(response.headers.get('location'), url).href);
      if (url.port || !allowedHosts.has(url.hostname)) throw new Error('GitHub 以外への転送は許可されていません');
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`取得に失敗しました (HTTP ${response.status})`);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw new Error('配布ファイルのサイズ上限を超えています');
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return Buffer.concat(chunks);
  }
  throw new Error('ダウンロードの転送回数が上限を超えています');
}

export async function readCatalog(value, request) {
  const data = JSON.parse(await download(catalogUrl(value), 256 * 1024, null, request));
  if (data?.version !== 1 || !Array.isArray(data.items) || data.items.length > 200) throw new Error('カタログの形式を確認してください');
  return data.items.map(item => {
    const { url, file } = releaseAsset(item);
    return {
      kind: item.kind,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0,100) : file,
      url: url.href,
    };
  });
}

export function downloadRelease(entry, request) {
  const { url, limit } = releaseAsset(entry);
  return download(url, limit, releaseHosts, request);
}
