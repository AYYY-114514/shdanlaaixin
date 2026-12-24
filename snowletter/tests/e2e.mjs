/**
 * 雪夜来信 · 真实浏览器端到端验收
 * 运行：node tests/e2e.mjs
 * 自动启动临时服务器和 Chrome，覆盖：手机前台互动、后台首次设置、实时预览、
 * 校验报错、发布、SSE 同步、草稿恢复、撤销、改密码、退出登录、恢复默认、移动后台与离线 PWA。
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const DEFAULT_CONTENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'default-content.json'), 'utf8'));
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

async function waitFor(predicate, { timeout = 6000, interval = 100, message = '等待条件超时' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const result = await predicate();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`${message}${lastError ? `：${lastError.message}` : ''}`);
}

async function waitForText(locator, expected, timeout = 6000) {
  await waitFor(
    async () => (await locator.textContent())?.trim() === expected,
    { timeout, message: `文字没有变成「${expected}」` },
  );
}

const executablePath = findBrowser();
if (!executablePath) {
  console.error('没有找到 Chrome / Edge，无法运行浏览器测试。可设置环境变量 CHROME_PATH。');
  process.exit(1);
}

const port = await freePort();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snowletter-e2e-'));
const base = `http://127.0.0.1:${port}`;
const serverProcess = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    AUTO_OPEN: '0',
    DATA_DIR: dataDir,
    TRUST_PROXY: '0',
    ADMIN_PASSWORD: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '';
serverProcess.stdout.on('data', (chunk) => {
  serverOutput += chunk.toString();
});
serverProcess.stderr.on('data', (chunk) => {
  serverOutput += chunk.toString();
});
await waitFor(
  async () => {
    if (serverProcess.exitCode !== null) throw new Error(`测试服务器退出：\n${serverOutput}`);
    try {
      return (await fetch(`${base}/api/health`)).ok;
    } catch {
      return false;
    }
  },
  { timeout: 10000, message: '测试服务器没有启动' },
);

const browser = await chromium.launch({ executablePath, headless: true });
const browserErrors = [];
let passed = 0;

function attachDiagnostics(page, label) {
  page.on('pageerror', (error) => browserErrors.push(`[${label}] pageerror: ${error.message}`));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' && !text.includes('Failed to load resource')) {
      browserErrors.push(`[${label}] console: ${text}`);
    }
  });
}

async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.error(`  ✗ ${name}`);
    throw error;
  }
}

async function getContent() {
  return (await (await fetch(`${base}/api/content`)).json());
}

let adminContext;
let adminPage;
let visitorContext;
let visitorPage;
let adminCookie = '';

try {
  adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  adminPage = await adminContext.newPage();
  attachDiagnostics(adminPage, 'admin');
  // 仅自动接受刷新时的 beforeunload 提示；页面内的 <dialog> 不受影响。
  adminPage.on('dialog', async (dialog) => {
    await dialog.accept();
  });

  visitorContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  visitorPage = await visitorContext.newPage();
  attachDiagnostics(visitorPage, 'visitor');

  console.log('\n[1] 后台首次设置密码与初始状态');

  await step('首次打开 /admin 会进入设置密码界面', async () => {
    await adminPage.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await adminPage.waitForSelector('#setupPanel:not([hidden])');
    assert.equal(await adminPage.locator('#loginPanel').isVisible(), false);
    assert.equal(await adminPage.locator('#authLoading').isVisible(), false);
    assert.match(await adminPage.textContent('#setupTitle'), /先为后台上一把锁/);
    await adminPage.screenshot({ path: path.join(SHOTS, 'workflow-admin-setup.png') });
  });

  await step('两次密码不一致时给出明确提示，不会提交', async () => {
    await adminPage.fill('#setupPassword', 'TestPass!2026');
    await adminPage.fill('#setupConfirm', 'TestPass!2027');
    await adminPage.click('#setupSubmit');
    await adminPage.waitForSelector('#setupError:not([hidden])');
    assert.match(await adminPage.textContent('#setupError'), /两次输入的密码不一样/);
    assert.equal(await adminPage.locator('#setupPanel').isVisible(), true);
  });

  await step('设置密码成功后进入后台，编辑器和手机预览都已加载', async () => {
    await adminPage.fill('#setupConfirm', 'TestPass!2026');
    await adminPage.click('#setupSubmit');
    await adminPage.waitForSelector('#workspace:not([hidden])', { timeout: 15000 });
    await adminPage.waitForFunction(() => document.querySelector('#saveStatusText')?.textContent === '已发布');
    assert.equal(await adminPage.title(), '内容后台 · 雪夜来信');
    assert.equal(await adminPage.locator('.side-nav__item').count(), 6);
    assert.equal(await adminPage.locator('.panel:not([hidden])').getAttribute('data-panel'), 'base');
    assert.equal(await adminPage.locator('.panel:not([hidden]) .field').count(), 21);
    assert.equal(await adminPage.locator('.editor .field').count(), 74);
    assert.equal(await adminPage.locator('.subgroup').count(), 9);
    assert.equal(await adminPage.locator('#publishBtn').isDisabled(), true);
    const preview = adminPage.frameLocator('#previewFrame');
    await waitForText(preview.locator('.hero__title-line--accent > span'), '寄给你');
    const cookies = await adminContext.cookies(base);
    adminCookie = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
    assert.ok(cookies.some((cookie) => cookie.name === 'snowletter_admin' && cookie.httpOnly && cookie.sameSite === 'Strict'));
    await adminPage.screenshot({ path: path.join(SHOTS, 'workflow-admin-editor.png') });
  });

  console.log('\n[2] 手机端前台互动');

  await step('手机首屏无横向溢出，动态渲染三件小事与六颗星愿', async () => {
    await visitorPage.goto(base, { waitUntil: 'networkidle' });
    await visitorPage.waitForSelector('.ritual');
    await visitorPage.waitForTimeout(1200);
    const info = await visitorPage.evaluate(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      title: document.title,
      h1: document.querySelector('#heroTitle').innerText.replace(/\s+/g, ' '),
      rituals: document.querySelectorAll('.ritual').length,
      orbs: document.querySelectorAll('.wish-orb').length,
      paragraphs: document.querySelectorAll('#letterBody p').length,
      stage: document.querySelector('.hero').getBoundingClientRect().height,
      countdownTop: document.querySelector('#countdown').getBoundingClientRect().top,
    }));
    assert.equal(info.width, 390);
    assert.equal(info.scrollWidth, 390);
    assert.equal(info.rituals, 3);
    assert.equal(info.orbs, 6);
    assert.equal(info.paragraphs, 4);
    assert.match(info.title, /雪夜来信/);
    assert.match(info.h1, /把整个冬天/);
    assert.match(info.h1, /寄给你/);
    const unnamedButtons = await visitorPage.evaluate(
      () =>
        [...document.querySelectorAll('button')].filter((button) => {
          const aria = button.getAttribute('aria-label');
          return !(aria && aria.trim()) && !button.innerText.trim();
        }).length,
    );
    assert.equal(unnamedButtons, 0, '不应有无障碍名称的按钮');
  });

  await step('倒计时每秒更新', async () => {
    const before = await visitorPage.textContent('#cdSeconds');
    await visitorPage.waitForTimeout(1300);
    const after = await visitorPage.textContent('#cdSeconds');
    assert.notEqual(before, after);
    const days = Number(await visitorPage.textContent('#cdDays'));
    assert.ok(Number.isFinite(days) && days >= 0);
  });

  await step('轻触水晶球会摇晃并自动恢复，未产生报错', async () => {
    await visitorPage.click('#globeStage', { force: true });
    assert.equal(await visitorPage.locator('#globeStage.is-shaking').count(), 1);
    await visitorPage.waitForTimeout(1450);
    assert.equal(await visitorPage.locator('#globeStage.is-shaking').count(), 0);
  });

  await step('雪夜铃音按钮可开启和关闭', async () => {
    await visitorPage.click('#musicToggle');
    await waitFor(async () => (await visitorPage.getAttribute('#musicToggle', 'aria-pressed')) === 'true', {
      message: '铃音没有开启',
    });
    assert.equal(await visitorPage.getAttribute('#musicToggle', 'aria-label'), '关闭雪夜铃音');
    await visitorPage.waitForTimeout(500);
    await visitorPage.click('#musicToggle');
    await waitFor(async () => (await visitorPage.getAttribute('#musicToggle', 'aria-pressed')) === 'false', {
      message: '铃音没有关闭',
    });
  });

  await step('主按钮拆开手写信：信封收起、信纸出现并聚焦，关闭后可再次拆开', async () => {
    await visitorPage.click('[data-action="open-letter"]');
    await visitorPage.waitForSelector('#letterPaper:not([hidden])');
    await visitorPage.waitForTimeout(900);
    const opened = await visitorPage.evaluate(() => ({
      envelopeHidden: document.querySelector('#envelopeStage').hidden,
      paperHidden: document.querySelector('#letterPaper').hidden,
      top: Math.round(document.querySelector('#letterPaper').getBoundingClientRect().top),
      focused: document.activeElement === document.querySelector('#letterPaper'),
      paragraphs: [...document.querySelectorAll('#letterBody p')].map((p) => p.textContent),
      scrollY: Math.round(window.scrollY),
    }));
    assert.equal(opened.envelopeHidden, true);
    assert.equal(opened.paperHidden, false);
    assert.equal(opened.focused, true);
    assert.ok(opened.top >= 60 && opened.top < 180, `信纸顶部位置异常：${opened.top}`);
    assert.match(opened.paragraphs[0], /见字如面/);
    assert.equal(opened.paragraphs.length, 4);
    assert.ok(opened.scrollY > 500);
    assert.equal(await visitorPage.evaluate(() => sessionStorage.getItem('snowletter:letter-open:v1')), '1');
    await visitorPage.screenshot({ path: path.join(SHOTS, 'workflow-mobile-letter.png') });
    await visitorPage.click('#letterClose');
    await visitorPage.waitForTimeout(700);
    assert.equal(await visitorPage.locator('#envelopeStage').isVisible(), true);
    assert.equal(await visitorPage.locator('#letterPaper').isHidden(), true);
    await visitorPage.click('#envelopeButton');
    await visitorPage.waitForSelector('#letterPaper:not([hidden])');
    await visitorPage.waitForTimeout(750);
    assert.equal(await visitorPage.locator('#letterPaper').isVisible(), true);
  });

  await step('三件小事可点亮、取消，并在刷新后保留', async () => {
    await visitorPage.locator('#rituals').scrollIntoViewIfNeeded();
    await visitorPage.waitForTimeout(850);
    const rituals = visitorPage.locator('.ritual');
    await rituals.nth(0).click();
    await rituals.nth(1).click();
    await waitFor(async () => (await visitorPage.textContent('#ritualCount')) === '2');
    assert.equal(await rituals.nth(0).getAttribute('aria-pressed'), 'true');
    assert.match(await visitorPage.textContent('#ritualBar'), /^$/);
    assert.equal(await visitorPage.evaluate(() => document.querySelector('#ritualBar').style.width), '66.6667%');
    await visitorPage.screenshot({ path: path.join(SHOTS, 'workflow-mobile-rituals.png') });
    await visitorPage.reload({ waitUntil: 'networkidle' });
    await visitorPage.waitForSelector('.ritual');
    await waitFor(async () => (await visitorPage.textContent('#ritualCount')) === '2');
    assert.equal(await visitorPage.locator('#letterPaper').isVisible(), true, '拆信状态应在刷新后恢复');
    assert.equal(await visitorPage.locator('.ritual').nth(1).getAttribute('aria-pressed'), 'true');
    await visitorPage.locator('.ritual').nth(1).click();
    await waitFor(async () => (await visitorPage.textContent('#ritualCount')) === '1');
    assert.equal(await visitorPage.locator('.ritual').nth(1).getAttribute('aria-pressed'), 'false');
  });

  await step('六颗星愿彩球可用鼠标与键盘拆开，卡片同步更新', async () => {
    await visitorPage.locator('#wishes').scrollIntoViewIfNeeded();
    await visitorPage.waitForTimeout(950);
    const orbs = visitorPage.locator('.wish-orb');
    assert.equal(await orbs.count(), 6);
    await orbs.nth(1).click();
    await visitorPage.waitForTimeout(620);
    assert.equal(await visitorPage.textContent('#wishLabel'), '给正在赶路的你');
    assert.equal(await visitorPage.textContent('#wishCount'), '02 / 06');
    assert.equal(await visitorPage.textContent('#wishQuote'), '慢慢来，好运正在雪地里赶路。');
    assert.equal(await visitorPage.textContent('#wishHint'), '再挑一颗，收下另一句祝福。');
    assert.equal(await orbs.nth(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await visitorPage.locator('#wishCard.is-active').count(), 1);
    await visitorPage.screenshot({ path: path.join(SHOTS, 'workflow-mobile-wishes.png') });
    await orbs.nth(5).focus();
    await visitorPage.keyboard.press('Enter');
    await visitorPage.waitForTimeout(300);
    assert.equal(await visitorPage.textContent('#wishLabel'), '给每一个明天的你');
    assert.equal(await visitorPage.textContent('#wishCount'), '06 / 06');
    assert.equal(await orbs.nth(5).getAttribute('aria-pressed'), 'true');
    assert.equal(await orbs.nth(1).getAttribute('aria-pressed'), 'false');
  });

  console.log('\n[3] 后台编辑、草稿预览、校验与发布');

  await step('修改大标题会变为未保存状态，草稿只出现在后台预览，访客端保持不变', async () => {
    const preview = adminPage.frameLocator('#previewFrame');
    await adminPage.fill('#field-hero-titleBottom', '寄给屏幕前的你');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '有未保存修改');
    assert.equal(await adminPage.locator('#publishBtn').isDisabled(), false);
    assert.equal(await adminPage.locator('#revertBtn').isVisible(), true);
    await waitForText(preview.locator('.hero__title-line--accent > span'), '寄给屏幕前的你');
    assert.equal((await visitorPage.textContent('.hero__title-line--accent > span')).trim(), '寄给你');
    assert.equal((await getContent()).content.hero.titleBottom, '寄给你');
    await waitFor(
      async () => (await adminPage.evaluate(() => localStorage.getItem('snowletter:admin-draft:v1')?.length || 0)) > 100,
      { message: '本地草稿没有在防抖结束后写入 localStorage' },
    );
  });

  await step('切换栏目会显示对应表单，并让实时预览跳到对应区域', async () => {
    await adminPage.locator('.side-nav__item', { hasText: '手写信' }).click();
    await waitFor(async () => (await adminPage.locator('.panel:not([hidden])').getAttribute('data-panel')) === 'letter');
    assert.equal(await adminPage.locator('.panel[data-panel="letter"] .field').count(), 13);
    await waitFor(async () => (await adminPage.evaluate(() => window.scrollY)) === 0, {
      timeout: 2500,
      message: '切换栏目后后台没有平稳回到栏目顶部',
    });
    assert.ok(
      (await adminPage.locator('.panel:not([hidden])').evaluate((element) => element.getBoundingClientRect().top)) >= 70,
      '栏目面板标题不应该被顶部工具栏遮住',
    );
    const preview = adminPage.frameLocator('#previewFrame');
    await waitFor(async () => await preview.locator('#letterPaper').isVisible(), { message: '预览没有跳到并打开手写信' });
    assert.equal(await preview.locator('#envelopeStage').isHidden(), true);
    await waitFor(
      async () =>
        adminPage.evaluate(() => {
          const doc = document.querySelector('#previewFrame').contentDocument;
          return doc.defaultView.scrollY > 500;
        }),
      { message: '预览没有滚动到信件位置' },
    );
    const previewScroll = await adminPage.evaluate(() => {
      const doc = document.querySelector('#previewFrame').contentDocument;
      return { y: Math.round(doc.defaultView.scrollY), paperTop: Math.round(doc.querySelector('#letterPaper').getBoundingClientRect().top) };
    });
    assert.ok(previewScroll.y > 500, `预览没有滚动到信件位置：${JSON.stringify(previewScroll)}`);
  });

  await step('可在多个栏目同时修改并即时预览', async () => {
    const preview = adminPage.frameLocator('#previewFrame');
    await adminPage.fill('#field-letter-sectionTitle', '一封只寄给你的信');
    await adminPage.fill(
      '#field-letter-body',
      '见字如面。\n\n这是从内容后台寄出的新一封信。愿你今晚有热饮，有好梦，也有好消息。\n\n圣诞快乐。',
    );
    await adminPage.fill('#field-letter-signature', '—— 永远为你留灯的圣诞老人');
    await waitFor(async () => (await preview.locator('#letterBody p').count()) === 3);
    assert.match(await preview.locator('#letterBody').innerText(), /从内容后台寄出的新一封信/);
    assert.equal(await preview.locator('#paperTitle').textContent(), '写给今晚的你');

    await adminPage.locator('.side-nav__item', { hasText: '三件小事' }).click();
    await adminPage.fill('#field-moments-items-0-title', '把热可可慢慢喝完');
    await waitForText(preview.locator('.ritual').nth(0).locator('.ritual__title'), '把热可可慢慢喝完');
    await adminPage.locator('.side-nav__item', { hasText: '六颗星愿' }).click();
    await adminPage.fill('#field-wishes-items-5-text', '愿你被这个世界温柔相待，不止今夜。');
    assert.equal(await adminPage.locator('.panel:not([hidden]) .subgroup').count(), 6);
    await adminPage.locator('.side-nav__item', { hasText: '结尾与页脚' }).click();
    await adminPage.fill('#field-closing-titleAccent', '有雪，有光，有你在。');
  });

  await step('页面设置开关只影响预览，不会提前改动线上内容', async () => {
    await adminPage.locator('.side-nav__item', { hasText: '页面设置' }).click();
    const preview = adminPage.frameLocator('#previewFrame');
    const countdownToggle = adminPage.locator('#editor input[data-path="settings.showCountdown"]');
    await countdownToggle.uncheck();
    await waitFor(async () => await preview.locator('#countdown').isHidden(), { message: '预览中的倒计时没有隐藏' });
    assert.equal(await visitorPage.locator('#countdown').isVisible(), true);
    await countdownToggle.check();
    await waitFor(async () => await preview.locator('#countdown').isVisible(), { message: '预览中的倒计时没有恢复' });
    const snowToggle = adminPage.locator('#editor input[data-path="settings.snowfall"]');
    await snowToggle.uncheck();
    await waitFor(async () => await preview.locator('#snowCanvas').isHidden(), { message: '预览中的飘雪没有关闭' });
    await snowToggle.check();
    await waitFor(async () => await preview.locator('#snowCanvas').isVisible(), { message: '预览中的飘雪没有恢复' });
    assert.equal(await adminPage.locator('#saveStatusText').textContent(), '有未保存修改');
  });

  await step('留空必填内容时发布返回 422，字段红框提示且线上内容不变', async () => {
    const before = await getContent();
    await adminPage.locator('.side-nav__item', { hasText: '首页与品牌' }).click();
    await adminPage.fill('#field-hero-titleBottom', '');
    await adminPage.click('#publishBtn');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '发布失败，请重试', {
      timeout: 6000,
    });
    assert.equal(await adminPage.locator('.field.is-error').count(), 1);
    assert.match(await adminPage.locator('.field.is-error .field__error').first().textContent(), /不能留空/);
    assert.equal(await adminPage.locator('#field-hero-titleBottom').evaluate((el) => document.activeElement === el), true);
    const after = await getContent();
    assert.equal(after.version, before.version);
    assert.equal(after.content.hero.titleBottom, '寄给你');
  });

  await step('修正内容后发布成功，并清掉本地草稿与错误状态', async () => {
    await adminPage.fill('#field-hero-titleBottom', '寄给屏幕前的你');
    await adminPage.click('#publishBtn');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布', {
      timeout: 6000,
      message: '发布后没有回到已发布状态',
    });
    assert.equal(await adminPage.locator('.field.is-error').count(), 0);
    assert.equal(await adminPage.locator('#publishBtn').isDisabled(), true);
    assert.equal(await adminPage.locator('#revertBtn').isHidden(), true);
    assert.equal(await adminPage.evaluate(() => localStorage.getItem('snowletter:admin-draft:v1')), null);
    const current = await getContent();
    assert.equal(current.version, 2);
    assert.equal(current.content.hero.titleBottom, '寄给屏幕前的你');
    assert.equal(current.content.letter.sectionTitle, '一封只寄给你的信');
    assert.equal(current.content.moments.items[0].title, '把热可可慢慢喝完');
    assert.equal(current.content.wishes.items[5].text, '愿你被这个世界温柔相待，不止今夜。');
    assert.equal(current.content.closing.titleAccent, '有雪，有光，有你在。');
    const disk = JSON.parse(fs.readFileSync(path.join(dataDir, 'content.json'), 'utf8'));
    assert.equal(disk.version, 2);
    assert.equal(disk.content.hero.titleBottom, '寄给屏幕前的你');
    assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'default-content.json'), 'utf8')).hero.titleBottom, '寄给你');
  });

  await step('已打开的手机页面通过 SSE 自动同步，并保留拆信、彩球与点亮状态', async () => {
    await visitorPage.waitForFunction(
      () => document.querySelector('.hero__title-line--accent > span')?.textContent.trim() === '寄给屏幕前的你',
      null,
      { timeout: 6000 },
    );
    const after = await visitorPage.evaluate(() => ({
      letterVisible: !document.querySelector('#letterPaper').hidden,
      letterParagraphs: [...document.querySelectorAll('#letterBody p')].map((p) => p.textContent),
      signature: document.querySelector('.letter-paper__signature > span')?.textContent,
      ritualCount: document.querySelector('#ritualCount')?.textContent,
      ritualFirst: document.querySelector('.ritual .ritual__title')?.textContent,
      selectedWish: [...document.querySelectorAll('.wish-orb')].findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
      wishCount: document.querySelector('#wishCount')?.textContent,
      wishQuote: document.querySelector('#wishQuote')?.textContent,
      wishLabel: document.querySelector('#wishLabel')?.textContent,
      closingAccent: document.querySelector('.closing__accent')?.textContent,
      sectionTitle: document.querySelector('#letterTitle')?.textContent,
      toast: document.querySelector('#toast')?.textContent,
    }));
    assert.equal(after.letterVisible, true);
    assert.equal(after.letterParagraphs.length, 3);
    assert.match(after.letterParagraphs[1], /从内容后台寄出的新一封信/);
    assert.equal(after.signature, '—— 永远为你留灯的圣诞老人');
    assert.equal(after.ritualCount, '1');
    assert.equal(after.ritualFirst, '把热可可慢慢喝完');
    assert.equal(after.selectedWish, 5);
    assert.equal(after.wishCount, '06 / 06');
    assert.equal(after.wishQuote, '愿你被这个世界温柔相待，不止今夜。');
    assert.equal(after.wishLabel, '给每一个明天的你');
    assert.equal(after.closingAccent, '有雪，有光，有你在。');
    assert.equal(after.sectionTitle, '一封只寄给你的信');
    assert.match(after.toast, /换了新的文字|更新/);
  });

  await step('刷新后台与前台后，发布内容仍然保留', async () => {
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('#workspace:not([hidden])', { timeout: 15000 });
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布');
    assert.equal(await adminPage.inputValue('#field-hero-titleBottom'), '寄给屏幕前的你');
    assert.equal(await adminPage.locator('#versionNumber').textContent(), '2');
    assert.equal(await adminPage.locator('#draftBanner').isHidden(), true);
    await visitorPage.reload({ waitUntil: 'networkidle' });
    await visitorPage.waitForSelector('.ritual');
    await waitForText(visitorPage.locator('.hero__title-line--accent > span'), '寄给屏幕前的你');
    assert.match(await visitorPage.locator('#letterBody').innerText(), /从内容后台寄出的新一封信/);
    assert.equal(await visitorPage.locator('.ritual__title').first().textContent(), '把热可可慢慢喝完');
  });

  console.log('\n[4] 本地草稿、撤销、改密码、退出与恢复默认');

  await step('意外刷新后能发现并恢复本地草稿，也能撤销未发布修改', async () => {
    await adminPage.fill('#field-hero-titleTop', '草稿里的冬天');
    await adminPage.waitForTimeout(520);
    assert.ok((await adminPage.evaluate(() => localStorage.getItem('snowletter:admin-draft:v1')?.length)) > 100);
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('#workspace:not([hidden])', { timeout: 15000 });
    await adminPage.waitForSelector('#draftBanner:not([hidden])');
    assert.match(await adminPage.textContent('#draftBannerText'), /未发布草稿/);
    assert.equal(await adminPage.inputValue('#field-hero-titleTop'), '把整个冬天', '草稿不应悄悄覆盖当前输入');
    await adminPage.click('#restoreDraftBtn');
    assert.equal(await adminPage.inputValue('#field-hero-titleTop'), '草稿里的冬天');
    assert.equal(await adminPage.textContent('#saveStatusText'), '有未保存修改');
    await adminPage.click('#revertBtn');
    await adminPage.waitForSelector('#confirmDialog[open]');
    await adminPage.click('#confirmOk');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布');
    assert.equal(await adminPage.inputValue('#field-hero-titleTop'), '把整个冬天');
    assert.equal(await adminPage.locator('#draftBanner').isHidden(), true);
    assert.equal(await adminPage.evaluate(() => localStorage.getItem('snowletter:admin-draft:v1')), null);
  });

  await step('修改后台密码：当前密码错误会提示，成功后可保持登录', async () => {
    await waitFor(async () => (await adminPage.evaluate(() => window.scrollY)) >= 0);
    await adminPage.click('#passwordBtn');
    await adminPage.waitForSelector('#passwordDialog[open]');
    await adminPage.fill('#currentPassword', 'Wrong-Current-2026');
    await adminPage.fill('#newPassword', 'Second-Pass-2026!');
    await adminPage.fill('#confirmPassword', 'Second-Pass-2026!');
    await adminPage.click('#passwordSubmit');
    await adminPage.waitForSelector('#passwordError:not([hidden])');
    assert.match(await adminPage.textContent('#passwordError'), /当前密码不正确/);
    assert.equal(await adminPage.locator('#passwordDialog').evaluate((dialog) => dialog.open), true);
    await adminPage.fill('#currentPassword', 'TestPass!2026');
    await adminPage.click('#passwordSubmit');
    await waitFor(async () => (await adminPage.locator('#passwordDialog').evaluate((dialog) => dialog.open)) === false, {
      message: '密码对话框没有关闭',
    });
    assert.match(await adminPage.textContent('#adminToast'), /密码已更新/);
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('#workspace:not([hidden])', { timeout: 15000 });
    assert.equal(await adminPage.locator('#authView').isHidden(), true);
  });

  await step('退出登录后旧密码失效，新密码可以重新进入', async () => {
    await adminPage.click('#logoutBtn');
    await adminPage.waitForSelector('#confirmDialog[open]');
    await adminPage.click('#confirmOk');
    await adminPage.waitForSelector('#loginPanel:not([hidden])');
    assert.equal(await adminPage.locator('#workspace').isHidden(), true);
    await adminPage.fill('#loginPassword', 'TestPass!2026');
    await adminPage.click('#loginSubmit');
    await adminPage.waitForSelector('#loginError:not([hidden])');
    assert.match(await adminPage.textContent('#loginError'), /密码不正确/);
    await adminPage.fill('#loginPassword', 'Second-Pass-2026!');
    await adminPage.click('#loginSubmit');
    await adminPage.waitForSelector('#workspace:not([hidden])', { timeout: 15000 });
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布');
    assert.equal(await adminPage.inputValue('#field-hero-titleBottom'), '寄给屏幕前的你');
  });

  await step('恢复初始文案需要确认，发布后手机端同步回到默认文案', async () => {
    await adminPage.locator('.side-nav__item', { hasText: '页面设置' }).click();
    await adminPage.locator('#resetDefaultsBtn').click();
    await adminPage.waitForSelector('#confirmDialog[open]');
    assert.match(await adminPage.textContent('#confirmMessage'), /所有栏目会回到初始/);
    await adminPage.click('#confirmOk');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '有未保存修改');
    assert.equal(await adminPage.locator('#publishBtn').isDisabled(), false);
    assert.equal((await getContent()).content.hero.titleBottom, '寄给屏幕前的你', '恢复默认不应自动发布');
    await adminPage.click('#publishBtn');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布', { timeout: 6000 });
    const current = await getContent();
    assert.equal(current.version, 3);
    assert.deepEqual(current.content, DEFAULT_CONTENT);
    await visitorPage.waitForFunction(
      () => document.querySelector('.hero__title-line--accent > span')?.textContent.trim() === '寄给你',
      null,
      { timeout: 6000 },
    );
    assert.match(await visitorPage.locator('#letterBody').innerText(), /长大以后，我们很少再向圣诞老人许愿/);
    assert.equal(await visitorPage.locator('.ritual__title').first().textContent(), '慢慢喝完一杯热饮');
    assert.equal(await visitorPage.locator('.closing__accent').textContent(), '有雪，有光，有盼头。');
  });

  console.log('\n[5] 后台手机适配、长文案与无障碍细节');

  await step('后台在手机宽度下没有横向溢出，可用横向标签切换栏目', async () => {
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await adminPage.evaluate(() => window.scrollTo(0, 0));
    await adminPage.waitForTimeout(500);
    const info = await adminPage.evaluate(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      preview: getComputedStyle(document.querySelector('.preview-pane')).display,
      sideNav: getComputedStyle(document.querySelector('.side-nav')).display,
      tabs: getComputedStyle(document.querySelector('.mobile-tabs')).display,
      tabCount: document.querySelectorAll('.mobile-tab').length,
    }));
    assert.equal(info.width, 390);
    assert.ok(info.scrollWidth <= 390, `后台出现横向滚动：${info.scrollWidth}`);
    assert.equal(info.preview, 'none');
    assert.equal(info.sideNav, 'none');
    assert.notEqual(info.tabs, 'none');
    assert.equal(info.tabCount, 6);
    await adminPage.locator('.mobile-tab', { hasText: '手写信' }).click();
    await waitFor(async () => (await adminPage.locator('.panel:not([hidden])').getAttribute('data-panel')) === 'letter');
    assert.equal(await adminPage.locator('#field-letter-body').isVisible(), true);
    await adminPage.screenshot({ path: path.join(SHOTS, 'workflow-admin-mobile.png') });
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.waitForTimeout(300);
  });

  await step('后台所有输入框都有可访问标签', async () => {
    const unlabeled = await adminPage.evaluate(() => {
      const inputs = [...document.querySelectorAll('#workspace input, #workspace textarea, #authView input')];
      return inputs.filter((input) => {
        if (input.type === 'hidden') return false;
        if (input.getAttribute('aria-label')) return false;
        if (input.id) {
          const label = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
          if (label) return false;
        }
        return !input.closest('label');
      }).length;
    });
    assert.equal(unlabeled, 0);
  });

  await step('把标题改成很长的文案时，320–1440 像素宽度均不溢出，并会自动缩放/换行', async () => {
    await adminPage.locator('.side-nav__item', { hasText: '首页与品牌' }).click();
    await adminPage.fill('#field-hero-titleTop', '把整个冬天所有的星光和温柔都装进这封信');
    await adminPage.fill('#field-hero-titleBottom', '一起寄给此时此刻正在看屏幕的独一无二的你');
    await adminPage.fill('#field-meta-brand', '雪夜来信·特别长的品牌名称用来测试');
    await adminPage.fill('#field-meta-dateLabel', '二〇二六年十二月二十五日');
    await adminPage.fill('#field-hero-countdownLabel', '距离下一个圣诞夜还有');
    await adminPage.fill('#field-hero-countdownToday', '今夜正好 · 圣诞快乐，愿你被温柔以待');
    await adminPage.click('#publishBtn');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布', { timeout: 6000 });
    await visitorPage.waitForFunction(
      () => document.querySelector('#metaDescription') && document.querySelector('.hero__title-line')?.textContent.includes('所有'),
      null,
      { timeout: 6000 },
    );
    for (const width of [320, 390, 430, 768, 1024, 1440]) {
      await visitorPage.setViewportSize({ width, height: 900 });
      await visitorPage.waitForTimeout(220);
      const layout = await visitorPage.evaluate(() => ({
        width: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        fit: document.querySelector('.hero__title').dataset.titleFit,
        size: parseFloat(getComputedStyle(document.querySelector('.hero__title')).fontSize),
      }));
      assert.ok(layout.scrollWidth <= width, `${width}px 宽度出现了横向溢出：${layout.scrollWidth}`);
      assert.ok(['single-line', 'wrapped'].includes(layout.fit));
      assert.ok(layout.size > 12);
    }
    await visitorPage.setViewportSize({ width: 390, height: 844 });
    await visitorPage.evaluate(() => window.scrollTo(0, 0));
    await visitorPage.waitForTimeout(350);
    await visitorPage.screenshot({ path: path.join(SHOTS, 'workflow-mobile-long-title.png') });
    await adminPage.locator('.side-nav__item', { hasText: '页面设置' }).click();
    await adminPage.locator('#resetDefaultsBtn').click();
    await adminPage.click('#confirmOk');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '有未保存修改');
    await adminPage.click('#publishBtn');
    await waitFor(async () => (await adminPage.textContent('#saveStatusText')) === '已发布', { timeout: 6000 });
    assert.deepEqual((await getContent()).content, DEFAULT_CONTENT);
  });

  await step('开启“减少动态效果”时仍可阅读、拆信与选择星愿', async () => {
    const reducedContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const reducedPage = await reducedContext.newPage();
    attachDiagnostics(reducedPage, 'reduced');
    await reducedPage.goto(base, { waitUntil: 'networkidle' });
    await reducedPage.waitForSelector('.ritual');
    await reducedPage.waitForTimeout(350);
    assert.equal(await reducedPage.locator('#snowCanvas').isHidden(), true);
    assert.equal(await reducedPage.locator('.hero__title').isVisible(), true);
    await reducedPage.click('[data-action="open-letter"]');
    await reducedPage.waitForSelector('#letterPaper:not([hidden])');
    await reducedPage.waitForTimeout(200);
    assert.equal(await reducedPage.locator('#letterPaper').isVisible(), true);
    assert.equal(await reducedPage.evaluate(() => window.scrollY > 500), true);
    await reducedPage.locator('#wishes').scrollIntoViewIfNeeded();
    await reducedPage.locator('.wish-orb').nth(0).click();
    assert.equal(await reducedPage.textContent('#wishCount'), '01 / 06');
    await reducedContext.close();
  });

  await step('PWA 已注册 Service Worker，并能离线重新打开缓存页面', async () => {
    const pwaContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pwaPage = await pwaContext.newPage();
    attachDiagnostics(pwaPage, 'pwa');
    await pwaPage.goto(base, { waitUntil: 'networkidle' });
    await pwaPage.waitForSelector('.ritual');
    const swReady = await pwaPage.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
      ]);
      return Boolean(registration && registration.active);
    });
    assert.equal(swReady, true, 'Service Worker 没有就绪');
    await waitFor(async () => {
      const keys = await pwaPage.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith('snowletter-shell')));
      return keys.length > 0;
    }, { timeout: 5000, message: 'Shell 缓存没有建立' });
    await pwaContext.setOffline(true);
    await pwaPage.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await pwaPage.waitForSelector('.ritual', { timeout: 8000 });
    assert.match(await pwaPage.title(), /雪夜来信/);
    assert.equal(await pwaPage.locator('.ritual').count(), 3);
    assert.match(await pwaPage.textContent('#letterBody'), /见字如面/);
    await pwaContext.setOffline(false);
    await pwaContext.close();
  });

  if (browserErrors.length) {
    throw new Error(`浏览器页面报错：\n${browserErrors.join('\n')}`);
  }

  console.log(`\n全部通过：${passed} 项真实浏览器端到端验收 ✓\n`);
} catch (error) {
  console.error('\n端到端验收失败：');
  console.error(error);
  if (browserErrors.length) console.error('\n浏览器错误：\n' + browserErrors.join('\n'));
  process.exitCode = 1;
} finally {
  try {
    await browser.close();
  } catch {
    /* ignore */
  }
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
