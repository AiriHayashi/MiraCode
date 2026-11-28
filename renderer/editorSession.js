function storageKey(projectKey) {
  return 'mira.editor-session.v1.' + projectKey;
}
export function readEditorSession(projectKey) {
  if (!projectKey) return null;
  try {
    const session = JSON.parse(localStorage.getItem(storageKey(projectKey)));
    return session?.version === 1 ? session : null;
  } catch { return null; }
}
export function writeEditorSession(projectKey, session) {
  if (!projectKey) return;
  try { localStorage.setItem(storageKey(projectKey), JSON.stringify({version: 1, ...session})); }
  catch { /* Storage quota and private sessions may disable persistence. */ }
}
export function orderTabs(tabs, order, pins) {
  const rank = new Map(order.map((key, index) => [key, index]));
  return [...tabs].sort((left, right) => Number(pins.includes(right.key)) - Number(pins.includes(left.key)) ||
    (rank.get(left.key) ?? Infinity) - (rank.get(right.key) ?? Infinity));
}
