function isLocal(host) {
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '[::1]') return true;
  const octets = host.split('.');
  if (octets.length !== 4 || !octets.every(value => /^\d+$/.test(value))) return false;
  const [first,second] = octets.map(Number);
  return first === 127 || first === 10 || (first === 192 && second === 168) ||
    (first === 172 && second >= 16 && second <= 31);
}

export function browserAddress(input) {
  const value = input.trim();
  if (!value || /[\s\\]/u.test(value)) throw Error('Invalid URL');
  const explicit = /^[a-z][a-z\d+.-]*:\/\//i.test(value);
  const url = new URL(explicit ? value : 'https://' + value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Invalid URL');
  // Parse with HTTP again so its default port is normalized correctly.
  return !explicit && isLocal(url.hostname) ? new URL('http://' + value) : url;
}
