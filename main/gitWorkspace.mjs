import { createHash } from 'node:crypto';

export const diffFingerprint = diff => createHash('sha256').update(diff).digest('hex');

// Build an index-to-index patch from lines selected in an index-to-worktree diff.
export function selectedPatch(diff, selection) {
  const lines = diff.split('\n');
  const first = lines.findIndex(line => line.startsWith('@@ '));
  const header = lines.slice(0, first);
  if (first < 0 || header.filter(line => line.startsWith('diff --git ')).length !== 1 ||
      !header.some(line => line.startsWith('--- a/')) && !header.some(line => line.startsWith('--- "a/')) ||
      !header.some(line => line.startsWith('+++ b/')) && !header.some(line => line.startsWith('+++ "b/')) ||
      lines.includes('\\ No newline at end of file')) throw Error('この差分はファイル単位でステージしてください');
  if (!Array.isArray(selection) || !selection.length || selection.length > 5000) throw Error('ステージする行を選択してください');
  const chosen = new Set(selection);
  if (chosen.size !== selection.length || selection.some(i =>
    !Number.isInteger(i) || i < first || !/^[+-]/.test(lines[i] || ''))) throw Error('選択行が不正です');

  const output = header.filter(line => /^(diff --git |--- |\+\+\+ )/.test(line));
  let shift = 0;
  for (let index = first; index < lines.length - 1;) {
    const match = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(lines[index++]);
    if (!match) throw Error('差分形式を認識できません');
    const oldStart = Number(match[1]);
    const oldCount = Number(match[2] ?? 1);
    let newCount = 0;
    let changed = false;
    const body = [];
    while (index < lines.length - 1 && !lines[index].startsWith('@@ ')) {
      const line = lines[index];
      const selected = chosen.delete(index++);
      if (line[0] === '+' && !selected) continue;
      changed ||= selected;
      const result = line[0] === '-' && !selected ? ' ' + line.slice(1) : line;
      if (result[0] !== '-') newCount++;
      body.push(result);
    }
    if (!changed) continue;
    const newStart = oldStart + shift + Number(oldCount === 0) - Number(newCount === 0);
    output.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body);
    shift += newCount - oldCount;
  }
  if (chosen.size) throw Error('選択行を適用できません');
  return output.join('\n') + '\n';
}

export function parseWorktrees(output) {
  return output.split('\0\0').filter(Boolean).map(record => {
    const lines = record.split('\0');
    const value = key => lines.find(line => line.startsWith(key + ' '))?.slice(key.length + 1);
    return { directory: value('worktree'), branch: value('branch')?.replace(/^refs\/heads\//, ''),
      head: value('HEAD'), locked: lines.some(line => /^locked(?: |$)/.test(line)),
      prunable: lines.some(line => /^prunable(?: |$)/.test(line)), bare: lines.includes('bare') };
  }).filter(tree => tree.directory);
}
