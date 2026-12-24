/**
 * 为手机访问地址生成扫码卡片（PNG）。
 *
 *   npm run qr
 *   node scripts/make-qr.mjs https://your-domain.example
 *   node scripts/make-qr.mjs http://192.168.0.104:3000 手机扫码打开.png "同一 Wi-Fi · 扫码即开"
 *
 * 默认使用 PUBLIC_URL，否则自动取当前电脑的局域网 IPv4 地址 + PORT（默认 3000）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

function getLanAddress() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      found.push(entry.address);
    }
  }
  const score = (ip) =>
    /^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
  return found.sort((a, b) => score(a) - score(b) || a.localeCompare(b))[0] || '127.0.0.1';
}

const args = process.argv.slice(2);
const explicitUrl = args[0];
const url = explicitUrl || process.env.PUBLIC_URL || `http://${getLanAddress()}:${process.env.PORT || 3000}`;
let parsed;
try {
  parsed = new URL(url);
} catch {
  console.error(`地址格式不正确：${url}`);
  process.exit(1);
}
if (!['http:', 'https:'].includes(parsed.protocol)) {
  console.error('扫码地址需要以 http:// 或 https:// 开头。');
  process.exit(1);
}

const outputPath = path.resolve(
  ROOT,
  args[1] || (process.env.PUBLIC_URL || (explicitUrl && parsed.protocol === 'https:') ? '手机扫码打开-公网.png' : '手机扫码打开.png'),
);
const caption = args[2] || (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || /^[\d.]+$/.test(parsed.hostname)
  ? '手机与电脑连接同一个 Wi-Fi · 打开相机或微信扫一扫'
  : '打开相机或微信扫一扫 · 在手机浏览器中即可打开');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const qrDataUrl = await QRCode.toDataURL(url, {
  errorCorrectionLevel: 'M',
  margin: 2,
  width: 640,
  color: { dark: '#092019ff', light: '#fffaf0ff' },
});

const executablePath = findBrowser();
if (!executablePath) {
  fs.writeFileSync(outputPath, Buffer.from(qrDataUrl.split(',')[1], 'base64'));
  console.log(`没有找到 Chrome/Edge，已生成纯二维码：${outputPath}`);
  console.log(url);
  process.exit(0);
}

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1000px; height: 1280px; }
  body {
    position: relative; overflow: hidden; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; color: #13291f;
    background:
      radial-gradient(ellipse at 87% 8%, rgba(215, 173, 100, .26), transparent 35%),
      radial-gradient(ellipse at 5% 90%, rgba(24, 75, 59, .14), transparent 38%),
      #f4ecdf;
  }
  .frame { position: absolute; inset: 28px; border: 1px solid rgba(155, 121, 74, .33); border-radius: 14px; }
  .frame::before { content: ""; position: absolute; inset: 10px; border: 1px solid rgba(155, 121, 74, .14); border-radius: 8px; }
  header { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; padding: 64px 76px 0; }
  .brand { display: flex; align-items: center; gap: 14px; color: #173c30; }
  .mark { display: grid; place-items: center; width: 44px; height: 44px; border: 1px solid #b3894e; border-radius: 50%; color: #a17840; font-size: 26px; line-height: 1; }
  .brand strong { display: block; font-family: "SimSun", "Songti SC", serif; font-size: 25px; font-weight: 600; letter-spacing: .12em; }
  .brand small { display: block; margin-top: 3px; font-family: Georgia, serif; font-size: 9px; letter-spacing: .24em; color: #a17d4b; }
  .edition { font-family: Georgia, serif; font-size: 12px; letter-spacing: .24em; color: #987749; }
  main { position: relative; z-index: 1; padding: 48px 76px 0; text-align: center; }
  .eyebrow { margin: 0; font-family: Georgia, serif; font-size: 13px; font-weight: 600; letter-spacing: .25em; color: #9c7540; }
  h1 { margin: 15px 0 0; font-family: "SimSun", "Songti SC", serif; font-weight: 500; font-size: 66px; line-height: 1.22; letter-spacing: .05em; }
  h1 span { color: #9d6c31; }
  .lead { margin: 18px 0 0; font-size: 19px; line-height: 1.8; letter-spacing: .08em; color: #706b60; }
  .qr-card { position: relative; width: 596px; margin: 34px auto 0; padding: 26px 26px 22px; border-radius: 8px 38px 8px 38px; background: #fffdf7; box-shadow: 0 30px 60px rgba(68, 45, 20, .16), 0 3px 7px rgba(68, 45, 20, .08), inset 0 0 0 1px rgba(170, 136, 89, .23); }
  .qr-card::before { content: ""; position: absolute; top: 0; left: 0; width: 68px; height: 68px; border-top: 1px solid #b48c55; border-left: 1px solid #b48c55; border-radius: 7px 0 0 0; }
  .qr-card img { display: block; width: 544px; height: 544px; margin: 0 auto; border-radius: 3px; }
  .caption { margin: 13px 0 0; font-size: 16px; letter-spacing: .06em; color: #746e62; }
  .url { display: inline-block; max-width: 760px; margin-top: 26px; padding: 11px 24px 10px; border: 1px solid rgba(168, 132, 82, .36); border-radius: 999px; color: #1d4739; background: rgba(255, 253, 247, .55); font-family: Georgia, "Times New Roman", serif; font-size: 26px; letter-spacing: .05em; overflow-wrap: anywhere; }
  .note { display: flex; justify-content: center; gap: 15px; margin-top: 22px; color: #8c8476; font-size: 15px; letter-spacing: .05em; }
  .note i { display: inline-block; width: 4px; height: 4px; margin-top: 11px; border-radius: 50%; background: #b48b54; }
  footer { position: absolute; bottom: 55px; left: 0; right: 0; z-index: 1; display: flex; justify-content: center; align-items: center; gap: 16px; color: #988c79; font-size: 13px; letter-spacing: .12em; }
  footer b { color: #a37c47; font-size: 15px; }
  .snow { position: absolute; color: #c19b62; opacity: .4; font-size: 24px; }
  .snow.a { top: 118px; left: 90px; } .snow.b { top: 250px; right: 86px; font-size: 16px; } .snow.c { bottom: 190px; left: 70px; font-size: 18px; }
</style></head>
<body>
  <div class="frame"></div>
  <span class="snow a">✦</span><span class="snow b">✦</span><span class="snow c">✦</span>
  <header>
    <div class="brand"><span class="mark">✦</span><span><strong>雪夜来信</strong><small>NOËL LETTERS</small></span></div>
    <span class="edition">SCAN · TO OPEN</span>
  </header>
  <main>
    <p class="eyebrow">A LITTLE WINTER NIGHT, JUST FOR YOU</p>
    <h1>扫一扫，<br><span>拆开这封雪夜来信。</span></h1>
    <p class="lead">摇一摇水晶球，读一封手写信，拆开六颗只属于你的星愿。</p>
    <div class="qr-card">
      <img src="${qrDataUrl}" alt="手机访问二维码">
      <p class="caption">${escapeHtml(caption)}</p>
    </div>
    <div class="url">${escapeHtml(url)}</div>
    <div class="note"><span>无需安装 App</span><i></i><span>打开即看</span><i></i><span>支持添加到主屏幕</span></div>
  </main>
  <footer><b>✦</b><span>把整个冬天，寄给你。</span><b>✦</b></footer>
</body></html>`;

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1280 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: outputPath, type: 'png' });
} finally {
  await browser.close();
}

console.log(`已生成手机扫码卡片：${outputPath}`);
console.log(`访问地址：${url}`);
