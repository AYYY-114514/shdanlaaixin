/**
 * 把原创 SVG 图标渲染成 PWA 需要的 PNG。
 * 仅在修改图标后需要重新执行：npm run icons
 * 需要本机有 Chrome 或 Edge（Windows 默认路径会自动查找），以及 devDependency playwright-core。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const iconsDir = path.join(root, 'public', 'icons');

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
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

const executablePath = findBrowser();
if (!executablePath) {
  console.error('没有找到 Chrome / Edge。可以设置环境变量 CHROME_PATH 后重试。');
  process.exit(1);
}

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  async function render(svgFile, outputFile, size, transparent) {
    const svg = fs.readFileSync(path.join(iconsDir, svgFile), 'utf8');
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}svg{display:block;width:100%;height:100%}</style>${svg}`,
      { waitUntil: 'load' },
    );
    await page.screenshot({
      path: path.join(iconsDir, outputFile),
      type: 'png',
      omitBackground: transparent,
    });
    const stats = fs.statSync(path.join(iconsDir, outputFile));
    console.log(`已生成 ${outputFile}  ${size}×${size}  ${(stats.size / 1024).toFixed(1)} KB`);
  }

  await render('icon.svg', 'icon-512.png', 512, true);
  await render('icon.svg', 'icon-192.png', 192, true);
  await render('icon-maskable.svg', 'icon-maskable-512.png', 512, false);
  await render('icon-maskable.svg', 'apple-touch-icon.png', 180, false);
} finally {
  await browser.close();
}
