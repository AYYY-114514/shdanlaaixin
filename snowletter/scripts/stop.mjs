/**
 * 停止由 server.js 启动的雪夜来信服务。
 * 只读取 DATA_DIR/server.pid 里的进程号，不会影响其他 Node 程序。
 * 用法：npm run stop  或双击项目根目录的 stop.cmd
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readEnvValue(key) {
  if (process.env[key] !== undefined) return process.env[key];
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return undefined;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || match[1] !== key) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return undefined;
}

const dataDir = path.resolve(ROOT, readEnvValue('DATA_DIR') || 'data');
const pidPath = path.join(dataDir, 'server.pid');

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 额外核对命令行，避免在系统复用 PID 时误结束别的程序。 */
function looksLikeSnowletter(pid) {
  try {
    if (process.platform === 'win32') {
      const commandLine = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`],
        { encoding: 'utf8', windowsHide: true, timeout: 6000 },
      );
      return /server\.js/i.test(commandLine);
    }
    if (process.platform === 'linux') {
      const commandLine = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
      return /server\.js/i.test(commandLine);
    }
    const commandLine = execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 4000 });
    return /server\.js/i.test(commandLine);
  } catch {
    return false;
  }
}

if (!fs.existsSync(pidPath)) {
  console.log('没有发现正在运行的记录（server.pid）。如果网站已经停止，直接重新启动即可。');
  process.exit(0);
}

let record;
try {
  record = JSON.parse(fs.readFileSync(pidPath, 'utf8'));
} catch {
  fs.rmSync(pidPath, { force: true });
  console.log('运行记录已损坏，已清理。请重新启动网站。');
  process.exit(0);
}

const pid = Number(record.pid);
if (!Number.isInteger(pid) || pid <= 0) {
  fs.rmSync(pidPath, { force: true });
  console.log('运行记录里没有有效的进程号，已清理。');
  process.exit(0);
}

if (!isAlive(pid)) {
  fs.rmSync(pidPath, { force: true });
  console.log(`网站已经停止（进程 ${pid} 不在了），已清理运行记录。`);
  process.exit(0);
}

if (!looksLikeSnowletter(pid)) {
  fs.rmSync(pidPath, { force: true });
  console.log(`进程 ${pid} 现在不是雪夜来信，已清理过期的运行记录，不会结束其他程序。`);
  process.exit(0);
}

try {
  process.kill(pid, 'SIGTERM');
} catch {
  /* 进程可能刚好自行退出 */
}

const deadline = Date.now() + 3200;
while (Date.now() < deadline && isAlive(pid)) {
  await new Promise((resolve) => setTimeout(resolve, 120));
}
if (isAlive(pid)) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* ignore */
  }
}
fs.rmSync(pidPath, { force: true });
console.log('雪夜来信已经停止。双击 start.cmd，或在 VS Code 里按 F5 即可重新启动。');
