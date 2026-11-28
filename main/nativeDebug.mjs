import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execute = promisify(execFile);

export async function prepareNativeDebug({fs, directory, source, language, cwd, signal}) {
  const compiler = language === 'cpp' ? 'clang++' : 'clang';
  let executable = 'lldb-dap';
  let command = compiler;
  if (process.platform === 'darwin') {
    try {
      const options = {signal,timeout:8000};
      executable = (await execute('/usr/bin/xcrun',['--find','lldb-dap'],options)
        .catch(error=>{ signal.throwIfAborted(); return execute('/usr/bin/xcrun',['--find','lldb-vscode'],options); })).stdout.trim();
      command = (await execute('/usr/bin/xcrun',['--find',compiler],options)).stdout.trim();
      await fs.access(executable);
    } catch {
      signal.throwIfAborted();
      throw Error('ClangとLLDBのデバッグアダプターを検出できません。Xcodeのツールチェーンを選択してください。');
    }
  }
  const program = path.join(directory,'program');
  try {
    await execute(command,['-g','-O0','-x',language === 'cpp' ? 'c++' : 'c',source,'-o',program],{cwd,signal,timeout:20000,maxBuffer:1024*1024});
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 'ENOENT') throw Error(compiler + ' が見つかりません。');
    throw Error('ビルドに失敗しました。\n' + (error.stderr || error.message).slice(0,6000));
  }
  return {executable,program};
}
