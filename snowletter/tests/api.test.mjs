/**
 * 雪夜来信 · 接口与安全回归测试
 * 运行：node tests/api.test.mjs
 * 测试会自己启动临时服务器，使用系统临时目录，不会修改正式 data/ 里的数据。
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const DEFAULT_CONTENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'default-content.json'), 'utf8'));
const MUTATION_HEADERS = { 'X-Requested-With': 'snowletter-admin' };

let passed = 0;
const createdTempDirs = [];

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ✓ ${name}`);
    });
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

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  createdTempDirs.push(dir);
  return dir;
}

async function startServer({ dataDir, env = {} }) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      AUTO_OPEN: '0',
      DATA_DIR: dataDir,
      TRUST_PROXY: '0',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`测试服务器提前退出：\n${output}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) break;
    } catch {
      /* 还没开始监听 */
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  if (Date.now() >= deadline) {
    child.kill();
    throw new Error(`测试服务器启动超时：\n${output}`);
  }
  return {
    base,
    child,
    getOutput: () => output,
    async stop() {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 2000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
}

function makeClient(base) {
  return async function call(urlPath, options = {}) {
    const { method = 'GET', body, cookie, headers = {}, origin = base } = options;
    const requestHeaders = { ...headers };
    if (origin) requestHeaders.Origin = origin;
    if (cookie) requestHeaders.Cookie = cookie;
    if (body !== undefined && !Object.keys(requestHeaders).some((key) => key.toLowerCase() === 'content-type')) {
      requestHeaders['Content-Type'] = 'application/json';
    }
    const response = await fetch(`${base}${urlPath}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* HTML / binary / plain text */
    }
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    const cookieHeader = setCookies.map((value) => value.split(';')[0]).join('; ');
    return { response, status: response.status, json, text, setCookies, cookieHeader };
  };
}

function mutation(cookie, base, extra = {}) {
  return {
    method: 'POST',
    cookie,
    headers: MUTATION_HEADERS,
    origin: base,
    ...extra,
  };
}

function openSse(url) {
  const controller = new AbortController();
  const messages = [];
  const waiters = [];
  const pump = (async () => {
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'text/event-stream' } });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
          if (!dataLine) continue;
          try {
            const message = JSON.parse(dataLine.slice(6));
            messages.push(message);
            for (let i = waiters.length - 1; i >= 0; i -= 1) {
              if (waiters[i].predicate(message)) {
                const waiter = waiters.splice(i, 1)[0];
                clearTimeout(waiter.timer);
                waiter.resolve(message);
              }
            }
          } catch {
            /* ignore malformed test messages */
          }
        }
      }
    } catch {
      /* abort closes the stream */
    }
  })();
  return {
    messages,
    waitFor(predicate, timeout = 4000) {
      const existing = messages.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('等待 SSE 消息超时')), timeout);
        waiters.push({ predicate, resolve, timer });
      });
    },
    async close() {
      controller.abort();
      await pump;
    },
  };
}

const dataDir = tempDir('snowletter-api');
let server = await startServer({ dataDir });
let call = makeClient(server.base);
let adminCookie = '';
let version = 1;

console.log('\n[1] 基础服务与静态资源');

await check('健康检查返回应用信息', async () => {
  const result = await call('/api/health');
  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.app, 'snowletter');
});

await check('默认文案可以读取且结构完整', async () => {
  const result = await call('/api/content');
  assert.equal(result.status, 200);
  assert.equal(result.json.version, 1);
  version = result.json.version;
  assert.equal(result.json.content.meta.brand, '雪夜来信');
  assert.equal(result.json.content.moments.items.length, 3);
  assert.equal(result.json.content.wishes.items.length, 6);
  assert.equal(result.response.headers.get('cache-control'), 'no-store');
});

await check('首页带有安全响应头与原创页面内容', async () => {
  const result = await call('/');
  assert.equal(result.status, 200);
  assert.match(result.text, /把整个冬天/);
  assert.match(result.text, /雪夜来信/);
  assert.match(result.response.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(result.response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(result.response.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(result.response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

await check('后台页禁止搜索引擎收录，且 PWA 清单可访问', async () => {
  const admin = await call('/admin');
  assert.equal(admin.status, 200);
  assert.match(admin.text, /noindex, nofollow/);
  assert.match(admin.text, /内容后台/);
  const manifest = await call('/manifest.webmanifest');
  assert.equal(manifest.status, 200);
  assert.match(manifest.response.headers.get('content-type'), /manifest\+json/);
  assert.equal(manifest.json.short_name, '雪夜来信');
  const sw = await call('/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.response.headers.get('content-type'), /javascript/);
});

await check('图标、缓存协商、HEAD 与 405 行为正确', async () => {
  const icon = await call('/icons/icon-192.png');
  assert.equal(icon.status, 200);
  assert.equal(icon.response.headers.get('content-type'), 'image/png');
  assert.ok(icon.response.headers.get('etag'));
  const etag = icon.response.headers.get('etag');
  const cached = await call('/icons/icon-192.png', { headers: { 'If-None-Match': etag } });
  assert.equal(cached.status, 304);
  assert.equal(cached.text, '');
  const head = await call('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.text, '');
  const post = await call('/', { method: 'POST' });
  assert.equal(post.status, 405);
});

await check('不能通过编码路径读取项目源码', async () => {
  const attempts = ['/..%2fserver.js', '/%2e%2e/server.js', '/..%5cserver.js', '/icons/..%2f..%2fserver.js'];
  for (const attempt of attempts) {
    const result = await call(attempt);
    assert.ok([403, 404, 400].includes(result.status), `${attempt} 返回了 ${result.status}`);
    assert.ok(!result.text.includes('loadDotEnv'), '响应中不应出现 server.js 源码');
  }
});

console.log('\n[2] 首次设置、登录与访问控制');

await check('未配置时 session 返回 configured=false', async () => {
  const result = await call('/api/admin/session');
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { configured: false, authenticated: false });
});

await check('设置密码必须带自定义请求头并同源', async () => {
  const noHeader = await call('/api/admin/setup', { method: 'POST', body: { password: 'Correct-Horse-25!' }, origin: server.base });
  assert.equal(noHeader.status, 403);
  assert.equal(noHeader.json.error, 'BAD_REQUEST_HEADER');
  const wrongOrigin = await call('/api/admin/setup', {
    ...mutation(null, server.base),
    body: { password: 'Correct-Horse-25!' },
    origin: 'http://evil.example',
  });
  assert.equal(wrongOrigin.status, 403);
  assert.equal(wrongOrigin.json.error, 'BAD_ORIGIN');
});

await check('弱密码会被拒绝，且不会写入后台密码', async () => {
  const weak = await call('/api/admin/setup', { ...mutation(null, server.base), body: { password: 'short' } });
  assert.equal(weak.status, 400);
  assert.equal(weak.json.error, 'WEAK_PASSWORD');
  const session = await call('/api/admin/session');
  assert.equal(session.json.configured, false);
});

await check('首次设置成功后立刻获得 HttpOnly 会话', async () => {
  const result = await call('/api/admin/setup', {
    ...mutation(null, server.base),
    body: { password: 'Correct-Horse-25!' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.ok(result.cookieHeader.startsWith('snowletter_admin='));
  assert.match(result.setCookies[0], /HttpOnly/i);
  assert.match(result.setCookies[0], /SameSite=Strict/i);
  adminCookie = result.cookieHeader;
  const session = await call('/api/admin/session', { cookie: adminCookie });
  assert.equal(session.json.configured, true);
  assert.equal(session.json.authenticated, true);
});

await check('重复设置密码会被拒绝；默认文案需要登录才能读取', async () => {
  const again = await call('/api/admin/setup', {
    ...mutation(adminCookie, server.base),
    body: { password: 'Another-Pass-99!' },
  });
  assert.equal(again.status, 409);
  assert.equal(again.json.error, 'ALREADY_CONFIGURED');
  const defaults = await call('/api/admin/defaults');
  assert.equal(defaults.status, 401);
  const network = await call('/api/admin/network');
  assert.equal(network.status, 401);
});

await check('登录错误密码返回 401，正确密码获得新会话', async () => {
  const wrong = await call('/api/admin/login', { ...mutation(null, server.base), body: { password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error, 'INVALID_PASSWORD');
  const right = await call('/api/admin/login', { ...mutation(null, server.base), body: { password: 'Correct-Horse-25!' } });
  assert.equal(right.status, 200);
  assert.ok(right.cookieHeader.startsWith('snowletter_admin='));
  adminCookie = right.cookieHeader;
});

await check('密码只保存 scrypt 摘要，不保存明文', async () => {
  const authText = fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8');
  assert.ok(!authText.includes('Correct-Horse-25!'));
  const record = JSON.parse(authText);
  assert.equal(record.algorithm, 'scrypt');
  assert.ok(record.salt.length >= 32);
  assert.ok(record.hash.length >= 128);
});

console.log('\n[3] 内容保存、校验与实时更新');

await check('内容更新接口需要登录与同源头', async () => {
  const edited = structuredClone(DEFAULT_CONTENT);
  edited.hero.titleBottom = '未授权修改';
  const noAuth = await call('/api/admin/content', {
    method: 'PUT',
    headers: MUTATION_HEADERS,
    origin: server.base,
    body: { content: edited },
  });
  assert.equal(noAuth.status, 401);
  const noHeader = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    origin: server.base,
    body: { content: edited },
  });
  assert.equal(noHeader.status, 403);
  const wrongOrigin = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: MUTATION_HEADERS,
    origin: 'http://evil.example',
    body: { content: edited },
  });
  assert.equal(wrongOrigin.status, 403);
});

await check('无效内容返回 422 与精确的字段错误', async () => {
  const bad = structuredClone(DEFAULT_CONTENT);
  bad.hero.titleBottom = '';
  bad.moments.items.pop();
  bad.hero.description = '雪'.repeat(500);
  const result = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: MUTATION_HEADERS,
    origin: server.base,
    body: { content: bad },
  });
  assert.equal(result.status, 422);
  assert.equal(result.json.error, 'VALIDATION_ERROR');
  const paths = result.json.issues.map((issue) => issue.path);
  assert.ok(paths.includes('hero.titleBottom'));
  assert.ok(paths.includes('moments.items'));
  assert.ok(paths.includes('hero.description'));
  const current = await call('/api/content');
  assert.equal(current.json.version, version);
  assert.equal(current.json.content.hero.titleBottom, '寄给你');
});

await check('错误的媒体类型、非法 JSON 与超大内容会被拒绝', async () => {
  const wrongType = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: { ...MUTATION_HEADERS, 'Content-Type': 'text/plain' },
    origin: server.base,
    body: 'hello',
  });
  assert.equal(wrongType.status, 415);
  const invalidJson = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: { ...MUTATION_HEADERS, 'Content-Type': 'application/json' },
    origin: server.base,
    body: '{not-json',
  });
  assert.equal(invalidJson.status, 400);
  assert.equal(invalidJson.json.error, 'INVALID_JSON');
  const huge = { content: { ...DEFAULT_CONTENT, junk: 'x'.repeat(110 * 1024) } };
  const tooBig = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: MUTATION_HEADERS,
    origin: server.base,
    body: huge,
  });
  assert.equal(tooBig.status, 413);
});

await check('合法修改会写入磁盘并增加版本号', async () => {
  const edited = structuredClone(DEFAULT_CONTENT);
  edited.meta.brand = '雪夜来信';
  edited.hero.titleBottom = '寄给独一无二的你';
  edited.letter.signature = '—— 永远为你留灯的人';
  edited.moments.items[0].title = '把热可可慢慢喝完';
  edited.wishes.items[0].label = '给今天的你';
  edited.wishes.items[0].text = '愿你的今天，有热汤也有星光。';
  const result = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: MUTATION_HEADERS,
    origin: server.base,
    body: { content: edited },
  });
  assert.equal(result.status, 200);
  assert.equal(result.json.changed, true);
  assert.equal(result.json.version, version + 1);
  version = result.json.version;
  assert.equal(result.json.content.hero.titleBottom, '寄给独一无二的你');
  const publicContent = await call('/api/content');
  assert.equal(publicContent.json.version, version);
  assert.equal(publicContent.json.content.letter.signature, '—— 永远为你留灯的人');
  const staticFallback = await call('/content.json');
  assert.equal(staticFallback.json.content.wishes.items[0].text, '愿你的今天，有热汤也有星光。');
  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'content.json'), 'utf8'));
  assert.equal(onDisk.version, version);
  assert.equal(onDisk.content.moments.items[0].title, '把热可可慢慢喝完');
  assert.equal(DEFAULT_CONTENT.hero.titleBottom, '寄给你', '默认模板文件不应被修改');
});

await check('内容没有变化时不会凭空增加版本号', async () => {
  const current = (await call('/api/content')).json.content;
  const result = await call('/api/admin/content', {
    method: 'PUT',
    cookie: adminCookie,
    headers: MUTATION_HEADERS,
    origin: server.base,
    body: { content: current },
  });
  assert.equal(result.status, 200);
  assert.equal(result.json.changed, false);
  assert.equal(result.json.version, version);
});

await check('SSE 会广播 ready 与发布更新事件', async () => {
  const sse = openSse(`${server.base}/api/events`);
  try {
    const ready = await sse.waitFor((message) => message.type === 'ready');
    assert.equal(ready.version, version);
    const edited = structuredClone(DEFAULT_CONTENT);
    edited.closing.titleAccent = '有花，有光，有盼头。';
    const started = Date.now();
    const result = await call('/api/admin/content', {
      method: 'PUT',
      cookie: adminCookie,
      headers: MUTATION_HEADERS,
      origin: server.base,
      body: { content: edited },
    });
    assert.equal(result.status, 200);
    assert.equal(result.json.version, version + 1);
    version = result.json.version;
    const update = await sse.waitFor((message) => message.type === 'update' && message.version === version);
    assert.equal(update.version, version);
    assert.ok(Date.now() - started < 3000);
  } finally {
    await sse.close();
  }
});

await check('默认文案接口需要登录并返回初始模板', async () => {
  const unauth = await call('/api/admin/defaults');
  assert.equal(unauth.status, 401);
  const result = await call('/api/admin/defaults', { cookie: adminCookie });
  assert.equal(result.status, 200);
  assert.equal(result.json.content.hero.titleBottom, '寄给你');
  const network = await call('/api/admin/network', { cookie: adminCookie });
  assert.equal(network.status, 200);
  assert.ok(Array.isArray(network.json.urls));
  assert.ok(network.json.urls.some((item) => item.url.includes('localhost')));
});

console.log('\n[4] 修改密码、退出与重启后的持久化');

await check('修改密码会校验当前密码并让旧会话失效', async () => {
  const oldCookie = adminCookie;
  const wrong = await call('/api/admin/password', {
    ...mutation(oldCookie, server.base),
    body: { currentPassword: 'not-the-password', newPassword: 'New-Pass-2026!' },
  });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.json.error, 'INVALID_CURRENT_PASSWORD');
  const same = await call('/api/admin/password', {
    ...mutation(oldCookie, server.base),
    body: { currentPassword: 'Correct-Horse-25!', newPassword: 'Correct-Horse-25!' },
  });
  assert.equal(same.status, 400);
  assert.equal(same.json.error, 'SAME_PASSWORD');
  const changed = await call('/api/admin/password', {
    ...mutation(oldCookie, server.base),
    body: { currentPassword: 'Correct-Horse-25!', newPassword: 'New-Pass-2026!' },
  });
  assert.equal(changed.status, 200);
  adminCookie = changed.cookieHeader;
  assert.ok(adminCookie && adminCookie !== oldCookie);
  const oldSession = await call('/api/admin/session', { cookie: oldCookie });
  assert.equal(oldSession.json.authenticated, false);
  const newSession = await call('/api/admin/session', { cookie: adminCookie });
  assert.equal(newSession.json.authenticated, true);
  const oldLogin = await call('/api/admin/login', { ...mutation(null, server.base), body: { password: 'Correct-Horse-25!' } });
  assert.equal(oldLogin.status, 401);
  const newLogin = await call('/api/admin/login', { ...mutation(null, server.base), body: { password: 'New-Pass-2026!' } });
  assert.equal(newLogin.status, 200);
  const authText = fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8');
  assert.ok(!authText.includes('New-Pass-2026!'));
});

await check('退出登录后旧 cookie 失效', async () => {
  const login = await call('/api/admin/login', { ...mutation(null, server.base), body: { password: 'New-Pass-2026!' } });
  const cookieToKill = login.cookieHeader;
  assert.equal((await call('/api/admin/session', { cookie: cookieToKill })).json.authenticated, true);
  const logout = await call('/api/admin/logout', mutation(cookieToKill, server.base));
  assert.equal(logout.status, 200);
  assert.equal((await call('/api/admin/session', { cookie: cookieToKill })).json.authenticated, false);
  const sessionless = await call('/api/admin/content', {
    method: 'PUT',
    cookie: cookieToKill,
    headers: MUTATION_HEADERS,
    origin: server.base,
    body: { content: DEFAULT_CONTENT },
  });
  assert.equal(sessionless.status, 401);
});

await check('重启服务后，文案、密码与版本号仍然保留', async () => {
  await server.stop();
  server = await startServer({ dataDir });
  const call2 = makeClient(server.base);
  call = call2;
  const content = await call2('/api/content');
  assert.equal(content.json.version, version);
  assert.equal(content.json.content.closing.titleAccent, '有花，有光，有盼头。');
  const session = await call2('/api/admin/session');
  assert.equal(session.json.configured, true);
  assert.equal(session.json.authenticated, false);
  const oldLogin = await call2('/api/admin/login', { ...mutation(null, server.base), body: { password: 'Correct-Horse-25!' } });
  assert.equal(oldLogin.status, 401);
  const newLogin = await call2('/api/admin/login', { ...mutation(null, server.base), body: { password: 'New-Pass-2026!' } });
  assert.equal(newLogin.status, 200);
  adminCookie = newLogin.cookieHeader;
});

console.log('\n[5] 部署相关环境变量与登录限流');

await check('ADMIN_PASSWORD 环境变量可预置密码，且首次设置接口被锁定', async () => {
  const secondDir = tempDir('snowletter-env');
  const second = await startServer({
    dataDir: secondDir,
    env: { ADMIN_PASSWORD: 'Env-Provided-Pass-2026!', AUTH_MAX_ATTEMPTS: '3' },
  });
  try {
    const call2 = makeClient(second.base);
    const session = await call2('/api/admin/session');
    assert.equal(session.json.configured, true);
    assert.ok(!second.getOutput().includes('Env-Provided-Pass-2026!'), '日志不应输出明文密码');
    const setup = await call2('/api/admin/setup', {
      ...mutation(null, second.base),
      body: { password: 'Another-Password-25!' },
    });
    assert.equal(setup.status, 409);
    for (let i = 0; i < 3; i += 1) {
      const wrong = await call2('/api/admin/login', { ...mutation(null, second.base), body: { password: `wrong-${i}` } });
      assert.equal(wrong.status, 401);
    }
    const limited = await call2('/api/admin/login', {
      ...mutation(null, second.base),
      body: { password: 'Env-Provided-Pass-2026!' },
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.json.error, 'TOO_MANY_ATTEMPTS');
    assert.ok(Number(limited.response.headers.get('retry-after')) > 0);
  } finally {
    await second.stop();
  }
});

await check('API 404 返回 JSON 错误', async () => {
  const missing = await call('/api/not-exist');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, 'API_NOT_FOUND');
});

await server.stop();
for (const dir of createdTempDirs) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows 偶发文件占用，忽略清理失败 */
  }
}

console.log(`\n全部通过：${passed} 项接口与安全测试 ✓\n`);

process.on('unhandledRejection', (error) => {
  console.error(error);
  process.exitCode = 1;
});
