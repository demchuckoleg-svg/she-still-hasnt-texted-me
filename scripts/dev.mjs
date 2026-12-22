// Game server on 3001 (rebuilt on every change) plus the Vite page that proxies to it.
import { spawn } from 'node:child_process';

const run = (cmd, args) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
const first = run('npm', ['run', '--silent', 'build:server']);
first.on('exit', (code) => {
  if (code) process.exit(code);
  const children = [
    run('node', ['--watch', 'dist-server/index.mjs']),
    run('npm', ['run', '--silent', 'build:server', '--', '--watch=forever']),
    run('npx', ['vite', '--host', ...process.argv.slice(2)]),
  ];
  const stop = () => children.forEach((c) => c.kill());
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  children.forEach((c) => c.on('exit', stop));
});
