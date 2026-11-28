import { appendFileSync, writeSync } from 'node:fs';
import { format } from 'node:util';

export function writeDiagnostic(logPath, ...details) {
  const entry = format(...details) + '\n';
  try {
    // Writing to the descriptor directly keeps a closed pipe from emitting
    // an unhandled asynchronous error on Node's stderr stream.
    writeSync(2, entry);
  } catch {
    try {
      appendFileSync(logPath(), `${new Date().toISOString()} ${entry}`, 'utf8');
    } catch {
      // Diagnostics must not interrupt window startup or cleanup.
    }
  }
}
