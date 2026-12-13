#!/usr/bin/env node
// CZ-035-B (F-M4): create a protected MySQL option file from a password read on
// stdin and print only its path. The shell wrapper owns the lifecycle: it
// removes the parent directory after the client exits. The password never
// appears in argv, the environment, stdout or stderr.
import { createMysqlOptionFile } from './mysql-credentials.js';

let password = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  password += chunk;
});
process.stdin.on('end', () => {
  try {
    const credentials = createMysqlOptionFile(password);
    // Do not call cleanup(): the parent shell removes the directory after the
    // database client exits.
    process.stdout.write(credentials.path);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'credential file creation failed');
    process.exit(1);
  }
});
