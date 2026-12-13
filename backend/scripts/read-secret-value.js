#!/usr/bin/env node
// CZ-035-B: read one secret value through the hardened validator.
//
// Modes:
//   read-secret-value.js <file> <key> <root> <required:0|1>
//   read-secret-value.js --fd <fd> <key> <root>
//
// Output contract (CZ-035-B H-1 / 6.12H): on success the value is written to
// stdout followed by exactly one "x" sentinel and no trailing newline. The
// sentinel keeps the value byte-exact through the POSIX shell's command
// substitution, which strips every trailing newline; the shell loader removes
// exactly one trailing "x". Nothing is written to stdout on failure.
//
// The descriptor mode is the trust handoff from the root entrypoint to an
// unprivileged child: the reader validates the already-open descriptor (root
// ownership, regular file, mode, expected basename, containment) and reads with
// an explicit position. It never reopens the pathname and never closes or
// rewinds the caller-owned descriptor.
//
// Errors carry no secret contents.
import { readInheritedFd, readSecretFile } from './secret-file.js';

const args = process.argv.slice(2);

try {
  let value;
  if (args[0] === '--fd') {
    const [, rawFd, key, root] = args;
    if (!rawFd || !key) {
      console.error('read-secret-value: fd and key are required');
      process.exit(1);
    }
    value = readInheritedFd(rawFd, root, key);
  } else {
    const [filePath, key, root, requiredFlag] = args;
    if (!filePath || !key) {
      console.error('read-secret-value: file and key are required');
      process.exit(1);
    }
    value = readSecretFile(filePath, key, {
      enforceMode: requiredFlag === '1',
      root: requiredFlag === '1' ? root : undefined,
    });
  }
  process.stdout.write(value);
  process.stdout.write('x');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'secret validation failed');
  process.exit(1);
}
