import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';

export const MONGO_IMAGE = 'mongo:8.0@sha256:479e85ced54ffb8a40dade1dcde2da2a9ae858515b9415e9cc54bfb8f0575d01';

export function dockerExecutable(explicit) {
  if (explicit) return explicit;
  if (process.platform === 'win32') {
    for (const candidate of [path.join(homedir(), 'AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe'), 'C:/Program Files/Docker/Docker/resources/bin/docker.exe']) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return 'docker';
}

export function command(executable, args, { timeout = 30000, allowFailure = false, signal, env: overrides, cwd } = {}) {
  const env = { ...process.env, ...overrides };
  if (path.isAbsolute(executable)) env.PATH = path.dirname(executable) + path.delimiter + (env.PATH ?? '');
  return new Promise((resolve, reject) => {
    execFile(executable, args, { shell: false, env, cwd, timeout, signal, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && !allowFailure) return reject(new Error(`Docker ${args[0]} no pudo completarse. Revisá Docker Desktop/motor Linux, permisos y conectividad.`, { cause: error }));
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}
