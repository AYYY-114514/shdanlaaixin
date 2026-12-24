#!/usr/bin/env node
/**
 * 雪夜来信 · Snowletter
 * 零运行时依赖的圣诞互动贺卡服务端。
 *
 *   node server.js
 *
 * 提供：
 *   /            手机端互动页面
 *   /admin       内容后台（首次进入需要设置密码）
 *   /api/*       内容读取、登录、保存、实时更新（SSE）
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateContent, deepClone } from './lib/content.js';

const scrypt = promisify(crypto.scrypt);
const __filename = fileURLToPath(import.meta.url);
const ROOT = path.dirname(__filename);
const PUBLIC_DIR = path.join(ROOT, 'public');

/** 读取项目根目录的 .env（如存在），不会覆盖系统里已经设置的环境变量。 */
function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

loadDotEnv();

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);
const AUTO_OPEN = process.env.AUTO_OPEN === '1';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const SESSION_TTL_MS = Number(process.env.SESSION_DAYS || 7) * 24 * 60 * 60 * 1000;
const AUTH_WINDOW_MS = 10 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = Number(process.env.AUTH_MAX_ATTEMPTS || 10);
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

const SOURCE_DATA_DIR = path.join(ROOT, 'data');
const DEFAULT_CONTENT_PATH = path.join(SOURCE_DATA_DIR, 'default-content.json');
const DATA_DIR = path.resolve(process.env.DATA_DIR || SOURCE_DATA_DIR);
const CONTENT_PATH = path.join(DATA_DIR, 'content.json');
const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const PID_PATH = path.join(DATA_DIR, 'server.pid');

fs.mkdirSync(DATA_DIR, { recursive: true });

// ───────────────────────────── 基础工具 ─────────────────────────────

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function atomicWriteJson(filePath, value) {
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

function formatLogTime() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "connect-src 'self'",
    "font-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
  ].join('; '),
};

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, error) {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.code, message: error.message });
    return;
  }
  console.error(`[${formatLogTime()}] 未处理的错误:`, error);
  sendJson(res, 500, { error: 'INTERNAL_ERROR', message: '服务器开了个小差，请稍后再试。' });
}

function parseCookies(req) {
  const result = {};
  const header = req.headers.cookie;
  if (!header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

function clientIp(req) {
  if (TRUST_PROXY && typeof req.headers['x-forwarded-for'] === 'string') {
    return req.headers['x-forwarded-for'].split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isHttps(req) {
  if (req.socket.encrypted) return true;
  if (!TRUST_PROXY) return false;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  // 部分隧道（例如 localhost.run）不会补 X-Forwarded-Proto，但浏览器发起的
  // 写操作仍会带上 https 的 Origin。TRUST_PROXY=1 时据此把 Cookie 标为 Secure。
  const origin = req.headers.origin;
  if (typeof origin === 'string') {
    try {
      if (new URL(origin).protocol === 'https:') return true;
    } catch {
      /* 非法 Origin 交给 sameOrigin 拒绝 */
    }
  }
  return false;
}

function requestHost(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-host']) {
    return String(req.headers['x-forwarded-host']).split(',')[0].trim();
  }
  return req.headers.host || '';
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // 自定义请求头已阻止跨站表单/简单请求；Origin 缺失时由 Fetch 元数据兜底。
  try {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    if (parsed.host !== requestHost(req)) return false;
    // 直连时协议也必须完全一致；信任反向代理 / 隧道时，由代理负责外层 TLS，
    // 只要 Origin 的 host 与请求 host 匹配即可（避免隧道未补 X-Forwarded-Proto 时误拒）。
    if (TRUST_PROXY) return true;
    return parsed.protocol === (isHttps(req) ? 'https:' : 'http:');
  } catch {
    return false;
  }
}

function assertAdminMutation(req) {
  if (req.headers['x-requested-with'] !== 'snowletter-admin') {
    throw new HttpError(403, 'BAD_REQUEST_HEADER', '请求来源校验失败，请刷新后台后重试。');
  }
  if (!sameOrigin(req)) {
    throw new HttpError(403, 'BAD_ORIGIN', '请求来源校验失败，请通过后台页面操作。');
  }
}

async function readJsonBody(req, limit = 64 * 1024) {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', '请使用 JSON 格式提交。');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      req.resume();
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '提交的内容太长了。');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) throw new HttpError(400, 'EMPTY_BODY', '没有收到内容。');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '内容格式不正确。');
  }
}

// ───────────────────────────── 内容存储 ─────────────────────────────

const defaultCheck = validateContent(readJsonFile(DEFAULT_CONTENT_PATH));
if (!defaultCheck.ok) {
  console.error('默认文案校验失败，请检查 data/default-content.json：', defaultCheck.issues);
  process.exit(1);
}
const DEFAULT_CONTENT = Object.freeze(deepClone(defaultCheck.value));

function loadContentStore() {
  if (fs.existsSync(CONTENT_PATH)) {
    try {
      const stored = readJsonFile(CONTENT_PATH);
      const check = validateContent(stored.content);
      if (check.ok && Number.isFinite(stored.version)) {
        return {
          version: stored.version,
          updatedAt: stored.updatedAt || new Date().toISOString(),
          content: check.value,
        };
      }
      console.warn('data/content.json 校验未通过，已改用默认文案。');
    } catch (error) {
      console.warn('data/content.json 无法读取，已改用默认文案：', error.message);
    }
  }
  const initial = {
    version: 1,
    updatedAt: new Date().toISOString(),
    content: deepClone(DEFAULT_CONTENT),
  };
  atomicWriteJson(CONTENT_PATH, initial);
  return initial;
}

let contentStore = loadContentStore();

// ───────────────────────────── 管理员认证 ─────────────────────────────

function loadAuthRecord() {
  if (!fs.existsSync(AUTH_PATH)) return null;
  try {
    const record = readJsonFile(AUTH_PATH);
    if (
      typeof record.salt === 'string' &&
      typeof record.hash === 'string' &&
      record.salt.length >= 16 &&
      record.hash.length >= 64
    ) {
      return record;
    }
    console.warn('data/auth.json 格式不正确，已忽略。');
  } catch (error) {
    console.warn('data/auth.json 无法读取，已忽略：', error.message);
  }
  return null;
}

let authRecord = loadAuthRecord();
const sessions = new Map(); // token -> { expiresAt }
const authAttempts = new Map(); // ip -> { count, resetAt }

const SESSION_COOKIE = 'snowletter_admin';

async function makePasswordRecord(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  const now = new Date().toISOString();
  return {
    version: 1,
    algorithm: 'scrypt',
    salt,
    hash: Buffer.from(derived).toString('hex'),
    createdAt: authRecord?.createdAt || now,
    updatedAt: now,
  };
}

async function verifyPassword(password, record) {
  if (!record) return false;
  try {
    const derived = Buffer.from(await scrypt(password, record.salt, 64));
    const expected = Buffer.from(record.hash, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new HttpError(400, 'WEAK_PASSWORD', '密码需要 8–128 个字符。');
  }
  if (password.trim().length < 8) {
    throw new HttpError(400, 'WEAK_PASSWORD', '密码不能只由空格组成。');
  }
}

function authRateStatus(req) {
  const key = clientIp(req);
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) return { limited: false };
  if (entry.count < AUTH_MAX_ATTEMPTS) return { limited: false };
  return { limited: true, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

function recordAuthFailure(req) {
  const key = clientIp(req);
  const now = Date.now();
  let entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + AUTH_WINDOW_MS };
  }
  entry.count += 1;
  authAttempts.set(key, entry);
}

function clearAuthFailures(req) {
  authAttempts.delete(clientIp(req));
}

function sessionCookie(req, token, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

function issueSession(req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(token, { expiresAt });
  res.setHeader('Set-Cookie', sessionCookie(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  return token;
}

function clearSessionCookie(req, res) {
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
}

function getSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  // 滑动续期：每次有效访问把有效期延长到一周后。
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { token, expiresAt: session.expiresAt };
}

function requireAuth(req) {
  const session = getSession(req);
  if (!session) throw new HttpError(401, 'UNAUTHENTICATED', '登录已过期，请重新输入后台密码。');
  return session;
}

// 环境变量 ADMIN_PASSWORD 可以在首次启动时预置后台密码（适合部署到公网时使用）。
if (!authRecord && process.env.ADMIN_PASSWORD) {
  validateNewPassword(process.env.ADMIN_PASSWORD);
  authRecord = await makePasswordRecord(process.env.ADMIN_PASSWORD);
  atomicWriteJson(AUTH_PATH, authRecord);
  console.log('已根据环境变量 ADMIN_PASSWORD 初始化后台密码。');
}

// ───────────────────────────── 实时更新（SSE） ─────────────────────────────

const sseClients = new Set();

function broadcastUpdate() {
  const payload = `data: ${JSON.stringify({
    type: 'update',
    version: contentStore.version,
    updatedAt: contentStore.updatedAt,
  })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

const sseHeartbeat = setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(`: keep-alive ${Date.now()}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}, 20_000);
sseHeartbeat.unref?.();

function handleEvents(req, res) {
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(
    `data: ${JSON.stringify({ type: 'ready', version: contentStore.version, updatedAt: contentStore.updatedAt })}\n\n`,
  );
  sseClients.add(res);
  req.on('close', () => {
    sseClients.delete(res);
  });
}

// ───────────────────────────── 网络地址 ─────────────────────────────

function getLanAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      addresses.push(entry.address);
    }
  }
  // 家庭/办公室局域网地址排在前面，方便一眼找到。
  return [...new Set(addresses)].sort((a, b) => {
    const score = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
    return score(a) - score(b) || a.localeCompare(b);
  });
}

function getShareUrls() {
  const urls = [];
  if (PUBLIC_URL) urls.push({ label: '公网地址', url: PUBLIC_URL });
  urls.push({ label: '本机', url: `http://localhost:${PORT}` });
  for (const ip of getLanAddresses()) {
    urls.push({ label: '同一 Wi-Fi', url: `http://${ip}:${PORT}` });
  }
  return urls;
}

// ───────────────────────────── API 路由 ─────────────────────────────

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, { ok: true, app: 'snowletter', version: contentStore.version, time: new Date().toISOString() });
    return true;
  }

  if (pathname === '/api/content' && method === 'GET') {
    sendJson(res, 200, {
      version: contentStore.version,
      updatedAt: contentStore.updatedAt,
      content: contentStore.content,
    });
    return true;
  }

  if (pathname === '/api/events' && method === 'GET') {
    handleEvents(req, res);
    return true;
  }

  if (pathname === '/api/admin/session' && method === 'GET') {
    sendJson(res, 200, {
      configured: Boolean(authRecord),
      authenticated: Boolean(getSession(req)),
    });
    return true;
  }

  if (pathname === '/api/admin/setup' && method === 'POST') {
    assertAdminMutation(req);
    if (authRecord) throw new HttpError(409, 'ALREADY_CONFIGURED', '后台密码已经设置过了，请直接登录。');
    const rate = authRateStatus(req);
    if (rate.limited) {
      res.setHeader('Retry-After', String(rate.retryAfter));
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `操作太频繁，请在 ${rate.retryAfter} 秒后再试。`);
    }
    const body = await readJsonBody(req);
    try {
      validateNewPassword(body.password);
    } catch (error) {
      recordAuthFailure(req);
      throw error;
    }
    const record = await makePasswordRecord(body.password);
    atomicWriteJson(AUTH_PATH, record);
    authRecord = record;
    clearAuthFailures(req);
    sessions.clear();
    issueSession(req, res);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    assertAdminMutation(req);
    if (!authRecord) throw new HttpError(409, 'NOT_CONFIGURED', '还没有设置后台密码，请先完成首次设置。');
    const rate = authRateStatus(req);
    if (rate.limited) {
      res.setHeader('Retry-After', String(rate.retryAfter));
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `尝试次数太多，请在 ${rate.retryAfter} 秒后再试。`);
    }
    const body = await readJsonBody(req);
    const ok = typeof body.password === 'string' && (await verifyPassword(body.password, authRecord));
    if (!ok) {
      recordAuthFailure(req);
      throw new HttpError(401, 'INVALID_PASSWORD', '密码不正确，请再想一想。');
    }
    clearAuthFailures(req);
    issueSession(req, res);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/logout' && method === 'POST') {
    assertAdminMutation(req);
    const session = getSession(req);
    if (session) sessions.delete(session.token);
    clearSessionCookie(req, res);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/content' && method === 'PUT') {
    assertAdminMutation(req);
    requireAuth(req);
    const body = await readJsonBody(req, 96 * 1024);
    const check = validateContent(body.content);
    if (!check.ok) {
      sendJson(res, 422, {
        error: 'VALIDATION_ERROR',
        message: `有 ${check.issues.length} 处内容需要调整。`,
        issues: check.issues,
      });
      return true;
    }
    // 做一个语义比较：若文案完全没有变化，就不增加版本号。
    const unchanged = JSON.stringify(check.value) === JSON.stringify(contentStore.content);
    if (!unchanged) {
      contentStore = {
        version: contentStore.version + 1,
        updatedAt: new Date().toISOString(),
        content: check.value,
      };
      atomicWriteJson(CONTENT_PATH, contentStore);
      broadcastUpdate();
    }
    sendJson(res, 200, {
      ok: true,
      changed: !unchanged,
      version: contentStore.version,
      updatedAt: contentStore.updatedAt,
      content: contentStore.content,
    });
    return true;
  }

  if (pathname === '/api/admin/password' && method === 'POST') {
    assertAdminMutation(req);
    requireAuth(req);
    const rate = authRateStatus(req);
    if (rate.limited) {
      res.setHeader('Retry-After', String(rate.retryAfter));
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `操作太频繁，请在 ${rate.retryAfter} 秒后再试。`);
    }
    const body = await readJsonBody(req);
    const ok = typeof body.currentPassword === 'string' && (await verifyPassword(body.currentPassword, authRecord));
    if (!ok) {
      recordAuthFailure(req);
      throw new HttpError(400, 'INVALID_CURRENT_PASSWORD', '当前密码不正确。');
    }
    validateNewPassword(body.newPassword);
    if (body.currentPassword === body.newPassword) {
      throw new HttpError(400, 'SAME_PASSWORD', '新密码不能和当前密码相同。');
    }
    const record = await makePasswordRecord(body.newPassword);
    atomicWriteJson(AUTH_PATH, record);
    authRecord = record;
    sessions.clear();
    clearAuthFailures(req);
    issueSession(req, res);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/defaults' && method === 'GET') {
    requireAuth(req);
    sendJson(res, 200, { content: DEFAULT_CONTENT });
    return true;
  }

  if (pathname === '/api/admin/network' && method === 'GET') {
    requireAuth(req);
    sendJson(res, 200, { urls: getShareUrls() });
    return true;
  }

  return false;
}

// ───────────────────────────── 静态文件 ─────────────────────────────

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function resolvePublicFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'BAD_PATH', '路径格式不正确。');
  }
  if (decoded.includes('\0')) throw new HttpError(400, 'BAD_PATH', '路径格式不正确。');

  let relativePath;
  if (decoded === '/' || decoded === '/index.html') relativePath = 'index.html';
  else if (decoded === '/admin' || decoded === '/admin/' || decoded === '/admin.html') relativePath = 'admin.html';
  else relativePath = decoded.replace(/^[/\\]+/, '');

  const resolved = path.resolve(PUBLIC_DIR, relativePath);
  const publicRoot = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : `${PUBLIC_DIR}${path.sep}`;
  if (!resolved.startsWith(publicRoot)) {
    throw new HttpError(403, 'FORBIDDEN', '不能访问这个路径。');
  }
  return resolved;
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', '这个地址只支持 GET 请求。');
  }
  if (url.pathname === '/content.json') {
    // 静态部署兜底：与 /api/content 返回相同结构。
    sendJson(res, 200, contentStore);
    return;
  }
  const filePath = resolvePublicFile(url.pathname);
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new HttpError(404, 'NOT_FOUND', '没有找到这个页面。');
  }
  if (!stat.isFile()) throw new HttpError(404, 'NOT_FOUND', '没有找到这个页面。');

  const ext = path.extname(filePath).toLowerCase();
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ['.html', '.css', '.js', '.webmanifest'].includes(ext)
      ? 'no-cache'
      : 'public, max-age=86400',
    ETag: etag,
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const data = fs.readFileSync(filePath);
  headers['Content-Length'] = data.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : data);
}

// ───────────────────────────── HTTP 服务 ─────────────────────────────

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      const handled = await handleApi(req, res, url);
      if (!handled) throw new HttpError(404, 'API_NOT_FOUND', '接口不存在。');
      return;
    }
    serveStatic(req, res, url);
  } catch (error) {
    if (res.headersSent) {
      try {
        res.end();
      } catch {
        /* 忽略连接已断开的错误 */
      }
      return;
    }
    sendError(res, error);
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。可以关闭占用它的程序，或用 PORT=另一个端口 启动。`);
  } else {
    console.error('服务启动失败：', error);
  }
  process.exitCode = 1;
});

function printBanner() {
  const lines = [
    '',
    '  ✦ 雪夜来信 · Snowletter',
    `  本机打开   http://localhost:${PORT}`,
    ...getLanAddresses().slice(0, 3).map((ip) => `  手机打开   http://${ip}:${PORT}  （手机和电脑连同一个 Wi-Fi）`),
    `  内容后台   http://localhost:${PORT}/admin`,
    authRecord ? '  后台状态   已设置密码，请使用你的后台密码登录。' : '  后台状态   首次进入 /admin 时设置密码。',
    `  内容文件   ${CONTENT_PATH}`,
    '',
  ];
  console.log(lines.join('\n'));
}

function openBrowser() {
  if (process.env.NO_OPEN === '1') return;
  const url = `http://localhost:${PORT}/`;
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
    child.on('error', () => {});
    child.unref();
  } catch {
    /* 自动打开失败不影响服务 */
  }
}

server.listen(PORT, HOST, () => {
  try {
    atomicWriteJson(PID_PATH, { pid: process.pid, port: PORT, startedAt: new Date().toISOString() });
  } catch (error) {
    console.warn('无法写入 server.pid（不影响网站运行）：', error.message);
  }
  printBanner();
  if (AUTO_OPEN) openBrowser();
});

function shutdown(signal) {
  console.log(`\n收到 ${signal}，正在关闭雪夜来信…`);
  try {
    const record = readJsonFile(PID_PATH);
    if (record.pid === process.pid) fs.rmSync(PID_PATH, { force: true });
  } catch {
    /* 忽略退出时的清理错误 */
  }
  clearInterval(sseHeartbeat);
  for (const client of sseClients) {
    try {
      client.end();
    } catch {
      /* ignore */
    }
  }
  sseClients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
