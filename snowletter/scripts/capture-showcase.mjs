/**
 * 用全新临时数据启动网站，并用真实 Chrome 生成 README / 交付所用的展示截图。
 * 运行：node scripts/capture-showcase.mjs（需要先 npm install）
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function scrollThrough(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 560) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(110);
  }
  await page.waitForTimeout(450);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
}

const executablePath = findBrowser();
if (!executablePath) {
  console.error('没有找到 Chrome / Edge。可设置 CHROME_PATH。');
  process.exit(1);
}

const port = await freePort();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snowletter-showcase-'));
const base = `http://127.0.0.1:${port}`;
const serverProcess = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', AUTO_OPEN: '0', DATA_DIR: dataDir, TRUST_PROXY: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '';
serverProcess.stdout.on('data', (chunk) => {
  serverOutput += chunk.toString();
});
serverProcess.stderr.on('data', (chunk) => {
  serverOutput += chunk.toString();
});
for (let attempt = 0; attempt < 120; attempt += 1) {
  if (serverProcess.exitCode !== null) throw new Error(serverOutput);
  try {
    if ((await fetch(`${base}/api/health`)).ok) break;
  } catch {
    /* starting */
  }
  await sleep(80);
}

const browser = await chromium.launch({ executablePath, headless: true });
const shot = async (page, name, options = {}) => {
  const target = path.join(SHOTS, name);
  await page.screenshot({ path: target, ...options });
  console.log(`  ✓ ${name}`);
};

try {
  console.log('生成展示截图…');

  // 手机：首屏、整页、拆信、三件小事、六颗星愿
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const mobile = await mobileContext.newPage();
  await mobile.goto(base, { waitUntil: 'networkidle' });
  await mobile.waitForSelector('.ritual');
  await mobile.waitForTimeout(1500);
  await shot(mobile, '01-mobile-first-screen.png');
  await scrollThrough(mobile);
  await shot(mobile, '02-mobile-full.png', { fullPage: true });

  await mobile.locator('[data-action="open-letter"]').click();
  await mobile.waitForSelector('#letterPaper:not([hidden])');
  await mobile.waitForTimeout(1100);
  await shot(mobile, '03-mobile-letter.png');
  await mobile.locator('#letterClose').click();
  await mobile.waitForTimeout(800);

  await mobile.evaluate(() => document.querySelector('#rituals').scrollIntoView({ block: 'start' }));
  await mobile.waitForTimeout(1000);
  await mobile.locator('.ritual').nth(0).click();
  await mobile.locator('.ritual').nth(1).click();
  await mobile.waitForTimeout(750);
  await shot(mobile, '10-mobile-rituals.png');

  await mobile.evaluate(() => document.querySelector('#wishes').scrollIntoView({ block: 'start' }));
  await mobile.waitForTimeout(1000);
  await mobile.locator('.wish-orb').nth(1).click();
  await mobile.waitForTimeout(720);
  await shot(mobile, '04-mobile-wishes.png');
  await mobileContext.close();

  // 桌面：首屏与整页
  const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const desktop = await desktopContext.newPage();
  await desktop.goto(base, { waitUntil: 'networkidle' });
  await desktop.waitForSelector('.ritual');
  await desktop.waitForTimeout(1500);
  await shot(desktop, '06-desktop-first-screen.png');
  await scrollThrough(desktop);
  await shot(desktop, '05-desktop-full.png', { fullPage: true });

  // 后台：首次设置、桌面编辑器、手写信栏目、手机版
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const admin = await adminContext.newPage();
  await admin.goto(`${base}/admin`, { waitUntil: 'networkidle' });
  await admin.waitForSelector('#setupPanel:not([hidden])');
  await shot(admin, '09-admin-setup.png');
  await admin.fill('#setupPassword', 'ShowcasePass!2026');
  await admin.fill('#setupConfirm', 'ShowcasePass!2026');
  await admin.click('#setupSubmit');
  await admin.waitForSelector('#workspace:not([hidden])', { timeout: 15000 });
  await admin.waitForTimeout(2200);
  await shot(admin, '07-admin-editor.png');

  await admin.locator('.side-nav__item', { hasText: '手写信' }).click();
  await admin.waitForTimeout(1100);
  await shot(admin, '12-admin-letter.png');

  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.evaluate(() => window.scrollTo(0, 0));
  await admin.waitForTimeout(700);
  await shot(admin, '08-admin-mobile.png');
  await adminContext.close();

  console.log('完成。');
} finally {
  await browser.close();
  if (serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    await Promise.race([once(serverProcess, 'exit'), sleep(2000)]);
    if (serverProcess.exitCode === null) serverProcess.kill('SIGKILL');
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
