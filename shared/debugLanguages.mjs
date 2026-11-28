export function debugLanguage(file = '') {
  const extension = /\.([^.\/]+)$/.exec(file)?.[1];
  if (extension === 'C' || /^(cpp|cc|cxx|c\+\+)$/i.test(extension ?? '')) return 'cpp';
  if (extension === 'c') return 'c';
  if (/^py$/i.test(extension ?? '')) return 'python';
  if (/^(js|mjs|cjs)$/i.test(extension ?? '')) return 'node';
  return null;
}
