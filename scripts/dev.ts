import { spawn } from 'node:child_process';

const children = [
  spawn(process.execPath, ['--import','tsx','apps/api/src/server.ts'], { stdio: 'inherit', env: process.env }),
  spawn('npm', ['run','dev','-w','@ecommerce/web'], { stdio: 'inherit', env: process.env }),
];
const stop = () => children.forEach((child) => child.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
const [code] = await Promise.race(children.map((child) => new Promise<[number | null]>((resolve) => child.on('exit', (exitCode) => resolve([exitCode])))));
stop();
process.exitCode = code ?? 1;
