export function createGitOperations({ runGit, assertGitRepo, githubGitOptions }) {
  const active = new Set();
  const rows = output => output.trimEnd().split('\n').filter(Boolean);
  async function state(id) {
    await assertGitRepo(id);
    const [branches, stashes, rebasing] = await Promise.all([
      runGit(id, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']),
      runGit(id, ['stash', 'list', '--format=%H%x09%gd%x09%gs']),
      runGit(id, ['status', '--long']).then(output => /(?:rebase in progress|currently rebasing)/i.test(output)),
    ]);
    return {
      branches: rows(branches),
      stashes: rows(stashes).map(row => {
        const [id, ref, ...label] = row.split('\t');
        return { id, ref, label: label.join('\t') };
      }),
      rebasing: rebasing || await runGit(id, ['rev-parse', '--verify', 'REBASE_HEAD']).then(() => true, () => false),
    };
  }
  async function perform(id, operation, value) {
    if (active.has(id)) throw Error('Git 操作が進行中です。');
    active.add(id);
    try {
      const info = await state(id);
      if (info.rebasing && !['continue', 'abort', 'fetch'].includes(operation)) throw Error('先にリベースを完了または中止してください。');
      let args;
      switch (operation) {
        case 'createBranch':
          if (typeof value !== 'string' || value.length > 200 || value.startsWith('-') || value === 'HEAD') {
            throw Error('ブランチ名が不正です。');
          }
          await runGit(id, ['check-ref-format', '--branch', value]);
          args = ['branch', '--', value];
          break;
        case 'switch':
        case 'rebase':
          if (!info.branches.includes(value) || value.startsWith('-')) throw Error('ローカルブランチを選択してください。');
          args = operation === 'switch' ? ['switch', '--no-guess', '--', value] : ['-c', 'rebase.autoStash=false', 'rebase', '--', 'refs/heads/' + value];
          break;
        case 'stash':
          if (typeof value !== 'string' || value.length > 200 || /[\0\r\n]/.test(value)) throw Error('Stash の名前が不正です。');
          args = ['stash', 'push', '--include-untracked', ...(value.trim() ? ['-m', value.trim()] : [])];
          break;
        case 'apply':
          if (!info.stashes.some(item => item.id === value)) throw Error('Stash を選択してください。');
          args = ['stash', 'apply', '--index', value];
          break;
        case 'continue':
        case 'abort':
          if (!info.rebasing) throw Error('進行中のリベースはありません。');
          args = ['-c', 'core.editor=true', 'rebase', '--' + operation];
          break;
        case 'fetch': {
          const remote = await runGit(id, ['remote', 'get-url', 'origin']);
          args = [...await githubGitOptions(remote), 'fetch', 'origin'];
          break;
        }
        default: throw Error('未対応の Git 操作です。');
      }
      if (['switch', 'rebase', 'apply'].includes(operation) && (await runGit(id, ['status', '--porcelain'])).trim()) {
        throw Error('作業ツリーに変更があります。先にコミットまたは Stash してください。');
      }
      return (await runGit(id, args, { timeout: 120000 })).trim();
    } finally {
      active.delete(id);
    }
  }
  return { state, perform };
}
