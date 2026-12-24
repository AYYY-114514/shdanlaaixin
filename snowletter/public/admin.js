/* 雪夜来信 · 内容后台
 * 原生 JavaScript，无框架。文案草稿保存在浏览器本地，发布后写入服务器 data/content.json。
 */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const byId = (id) => document.getElementById(id);
const deepClone = (value) => JSON.parse(JSON.stringify(value));
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DRAFT_STORAGE_KEY = 'snowletter:admin-draft:v1';
const ADMIN_MUTATION_HEADER = { 'X-Requested-With': 'snowletter-admin' };

const els = {
  authView: byId('authView'),
  authLoading: byId('authLoading'),
  setupPanel: byId('setupPanel'),
  loginPanel: byId('loginPanel'),
  setupForm: byId('setupForm'),
  setupPassword: byId('setupPassword'),
  setupConfirm: byId('setupConfirm'),
  setupError: byId('setupError'),
  setupSubmit: byId('setupSubmit'),
  loginForm: byId('loginForm'),
  loginPassword: byId('loginPassword'),
  loginError: byId('loginError'),
  loginSubmit: byId('loginSubmit'),
  workspace: byId('workspace'),
  sideNav: byId('sideNav'),
  mobileTabs: byId('mobileTabs'),
  lanUrls: byId('lanUrls'),
  passwordBtn: byId('passwordBtn'),
  logoutBtn: byId('logoutBtn'),
  saveStatus: byId('saveStatus'),
  saveStatusText: byId('saveStatusText'),
  revertBtn: byId('revertBtn'),
  publishBtn: byId('publishBtn'),
  publishLabel: byId('publishLabel'),
  draftBanner: byId('draftBanner'),
  draftBannerText: byId('draftBannerText'),
  restoreDraftBtn: byId('restoreDraftBtn'),
  discardDraftBtn: byId('discardDraftBtn'),
  editor: byId('editor'),
  previewFrame: byId('previewFrame'),
  phoneScreen: byId('phoneScreen'),
  passwordDialog: byId('passwordDialog'),
  passwordForm: byId('passwordForm'),
  currentPassword: byId('currentPassword'),
  newPassword: byId('newPassword'),
  confirmPassword: byId('confirmPassword'),
  passwordError: byId('passwordError'),
  passwordSubmit: byId('passwordSubmit'),
  confirmDialog: byId('confirmDialog'),
  confirmTitle: byId('confirmTitle'),
  confirmMessage: byId('confirmMessage'),
  confirmOk: byId('confirmOk'),
  confirmCancel: byId('confirmCancel'),
  adminToast: byId('adminToast'),
};

const state = {
  authenticated: false,
  defaults: null,
  serverContent: null,
  serverVersion: 0,
  serverUpdatedAt: null,
  draft: null,
  defaultsDiffer: false,
  dirty: false,
  saving: false,
  saveError: false,
  panel: 'base',
  pendingDraft: null,
};

const fieldRefs = new Map(); // path -> { field, input, count }
let saveDraftTimer = 0;
let previewTimer = 0;
let toastTimer = 0;
let pendingConfirm = null;

function readPath(object, path) {
  return path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), object);
}

function setPath(object, path, value) {
  const keys = path.split('.');
  let target = object;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i];
    if (!target[key] || typeof target[key] !== 'object') target[key] = {};
    target = target[key];
  }
  target[keys[keys.length - 1]] = value;
}

function formatDateTime(value) {
  if (!value) return '刚刚';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '刚刚';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function showToast(message, tone = 'success') {
  if (!els.adminToast) return;
  els.adminToast.textContent = message;
  els.adminToast.classList.toggle('is-error', tone === 'error');
  els.adminToast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.adminToast.classList.remove('is-visible'), 3200);
}

async function api(path, { method = 'GET', body } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  };
  if (method !== 'GET') Object.assign(options.headers, ADMIN_MUTATION_HEADER);
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    const error = new Error('连接不上后台服务，请确认 server.js 正在运行。');
    error.status = 0;
    error.code = 'NETWORK_ERROR';
    throw error;
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    /* 非 JSON 响应在下面统一报错 */
  }
  if (!response.ok) {
    const error = new Error((data && data.message) || `请求失败（${response.status}）`);
    error.status = response.status;
    error.code = data && data.error;
    error.issues = (data && data.issues) || [];
    throw error;
  }
  return data;
}

/* ─────────────────────────── 后台栏目配置 ─────────────────────────── */

const field = (path, label, max, options = {}) => ({ kind: 'field', path, label, max, ...options });
const divider = (label) => ({ kind: 'divider', label });
const group = (title, badge, fields) => ({ kind: 'group', title, badge, fields });

function buildPanels() {
  return [
    {
      id: 'base',
      no: '01',
      title: '首页与品牌',
      shortTitle: '首页与品牌',
      desc: '品牌名称、首屏标题、按钮文字与收件人称呼。',
      fields: [
        divider('品牌与页面信息'),
        field('meta.brand', '品牌名称', 20, { span: 'half', hint: '显示在顶部导航与浏览器标题里。' }),
        field('meta.brandEn', '英文品牌名', 28, { span: 'half', hint: '显示在中文品牌下方的小字。' }),
        field('meta.year', '年份（背景装饰数字）', 8, { span: 'third' }),
        field('meta.dateLabel', '展示日期', 24, { span: 'third', hint: '倒计时会自动算到下一个 12 月 25 日。' }),
        field('meta.weekday', '星期（英文）', 16, { span: 'third' }),
        field('meta.pageTitle', '浏览器 / 分享标题', 60, { span: 'full' }),
        field('meta.pageDescription', '搜索与分享描述', 160, { span: 'full', multiline: true, rows: 2 }),

        divider('首屏文案'),
        field('hero.eyebrow', '标题上方的小眉题', 40, { span: 'half' }),
        field('hero.recipient', '收件人称呼', 20, { span: 'half', hint: '同时出现在首屏、礼物吊牌与寄信栏。' }),
        field('hero.recipientLabel', '称呼前缀', 4, { span: 'third' }),
        field('hero.dateCaption', '日期旁注', 16, { span: 'third' }),
        field('hero.globePlaque', '水晶球铭牌', 24, { span: 'third', hint: '刻在底座金色铭牌上的短句。' }),
        field('hero.titleTop', '大标题 · 第一行', 24, { span: 'half' }),
        field('hero.titleBottom', '大标题 · 第二行', 24, { span: 'half', hint: '这一行会用香槟金突出显示。' }),
        field('hero.description', '首屏开场白', 240, { span: 'full', multiline: true, rows: 3, hint: '支持换行，建议保留 2–3 行，读起来更有节奏。' }),
        field('hero.primaryLabel', '主按钮文字', 12, { span: 'third' }),
        field('hero.secondaryLabel', '次按钮文字', 12, { span: 'third' }),
        field('hero.globeHint', '水晶球下方提示', 30, { span: 'third' }),
        field('hero.scrollHint', '首屏底部引导语', 40, { span: 'full' }),
        field('hero.countdownLabel', '倒计时标题', 16, { span: 'half' }),
        field('hero.countdownToday', '圣诞节当天的祝福', 24, { span: 'half', hint: '12 月 25 日当天会替代倒计时数字出现。' }),
      ],
    },
    {
      id: 'letter',
      no: '02',
      title: '手写信',
      shortTitle: '手写信',
      desc: '收件人、标题、信件正文、落款与附言。',
      fields: [
        divider('栏目与信封'),
        field('letter.eyebrow', '栏目英文眉题', 48, { span: 'half' }),
        field('letter.sectionTitle', '栏目标题', 32, { span: 'half' }),
        field('letter.sectionIntro', '栏目引导语', 120, { span: 'full', multiline: true, rows: 2 }),
        field('letter.envelopeTo', '信封上的收件人', 28, { span: 'half', hint: '显示在信封正面，建议与首屏称呼相呼应。' }),
        field('letter.envelopeHint', '拆信提示', 28, { span: 'half' }),

        divider('信纸正文'),
        field('letter.title', '信纸标题', 32, { span: 'half' }),
        field('letter.greeting', '称呼', 36, { span: 'half', placeholder: '亲爱的你：' }),
        field('letter.body', '信件正文', 1800, {
          span: 'full',
          multiline: true,
          rows: 14,
          size: 'body',
          hint: '段落之间空一行。留白会被保留，信纸会自动排版。',
        }),
        field('letter.closing', '结尾祝福', 180, { span: 'full', multiline: true, rows: 3, size: 'tall', hint: '支持换行，适合写两句短短的话。' }),
        field('letter.signature', '落款签名', 64, { span: 'half', hint: '写在信纸右下角的手写签名。' }),
        field('letter.date', '写信日期 / 时刻', 40, { span: 'half' }),
        field('letter.ps', '附言 P.S.', 220, { span: 'full', multiline: true, rows: 2 }),
        field('letter.closeLabel', '「把信收好」按钮文字', 12, { span: 'half' }),
      ],
    },
    {
      id: 'moments',
      no: '03',
      title: '三件小事',
      shortTitle: '三件小事',
      desc: '标题、进度提示，以及三张可以点亮的小卡片。',
      fields: [
        divider('栏目文字'),
        field('moments.eyebrow', '栏目英文眉题', 48, { span: 'half' }),
        field('moments.title', '栏目标题', 32, { span: 'half' }),
        field('moments.intro', '栏目引导语', 140, { span: 'full', multiline: true, rows: 2 }),
        field('moments.progressLabel', '进度条旁的小标题', 20, { span: 'half' }),
        ...[0, 1, 2].map((index) =>
          group(`小事 ${String(index + 1).padStart(2, '0')}`, `${String(index + 1).padStart(2, '0')} / 03`, [
            field(`moments.items.${index}.title`, '卡片标题', 32, { span: 'four' }),
            field(`moments.items.${index}.doneLabel`, '点亮后的提示', 30, { span: 'third' }),
            field(`moments.items.${index}.text`, '卡片描述', 110, { span: 'full', multiline: true, rows: 2 }),
          ]),
        ),
      ],
    },
    {
      id: 'wishes',
      no: '04',
      title: '六颗星愿',
      shortTitle: '六颗星愿',
      desc: '星愿树旁的小标签，以及六颗彩球里藏着的悄悄话。',
      fields: [
        divider('栏目文字'),
        field('wishes.eyebrow', '栏目英文眉题', 48, { span: 'half' }),
        field('wishes.title', '栏目标题', 36, { span: 'half' }),
        field('wishes.intro', '栏目引导语', 140, { span: 'full', multiline: true, rows: 2 }),
        field('wishes.placeholder', '未拆彩球时的引导句', 100, { span: 'full', multiline: true, rows: 2, hint: '还没点击任何彩球时，卡片里显示的句子。' }),
        field('wishes.placeholderHint', '未拆彩球时的副提示', 40, { span: 'half' }),
        field('wishes.selectedHint', '拆开彩球后的副提示', 40, { span: 'half' }),
        ...[0, 1, 2, 3, 4, 5].map((index) =>
          group(`星愿 ${String(index + 1).padStart(2, '0')}`, `${String(index + 1).padStart(2, '0')} / 06`, [
            field(`wishes.items.${index}.label`, '彩球标签', 20, { span: 'third', placeholder: '给此刻的你' }),
            field(`wishes.items.${index}.text`, '悄悄话', 100, { span: 'four', multiline: true, rows: 2, placeholder: '写一句想送出的祝福……' }),
          ]),
        ),
      ],
    },
    {
      id: 'closing',
      no: '05',
      title: '结尾与页脚',
      shortTitle: '结尾与页脚',
      desc: '滚动横幅、收尾祝福、页脚署名与后台入口文字。',
      fields: [
        divider('滚动横幅'),
        field('closing.marquee', '循环滚动的横幅文字', 120, { span: 'full', hint: '建议使用“短句 · 短句 · 短句 ·”的节奏，用圆点隔开。' }),
        divider('收尾祝福'),
        field('closing.eyebrow', '收尾英文眉题', 60, { span: 'full' }),
        field('closing.title', '收尾标题 · 第一行', 24, { span: 'half' }),
        field('closing.titleAccent', '收尾标题 · 金色第二行', 28, { span: 'half' }),
        field('closing.note', '收尾寄语', 200, { span: 'full', multiline: true, rows: 2 }),
        divider('页脚与按钮'),
        field('closing.signature', '页脚署名', 56, { span: 'half' }),
        field('closing.footerSmall', '页脚英文小字', 90, { span: 'half' }),
        field('closing.adminLabel', '后台入口文字', 12, { span: 'half' }),
        field('closing.backToTopLabel', '「再看一眼雪景」按钮文字', 16, { span: 'half' }),
      ],
    },
    {
      id: 'settings',
      no: '06',
      title: '页面设置',
      shortTitle: '页面设置',
      desc: '控制飘雪和倒计时，也可以恢复初始文案。',
      settings: true,
      fields: [],
    },
  ];
}

const PANELS = buildPanels();

/* ─────────────────────────── 编辑器 DOM ─────────────────────────── */

function makeIcon(symbol) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${symbol}`);
  svg.appendChild(use);
  return svg;
}

function createField(spec) {
  if (spec.kind === 'divider') {
    const element = document.createElement('div');
    element.className = 'field-divider';
    element.setAttribute('role', 'presentation');
    const title = document.createElement('span');
    title.textContent = spec.label;
    element.appendChild(title);
    return element;
  }

  const wrap = document.createElement('div');
  wrap.className = 'field';
  if (spec.span === 'full') wrap.classList.add('field--wide');
  if (spec.span === 'third') wrap.classList.add('field--third');
  if (spec.span === 'four') wrap.classList.add('field--four');
  wrap.dataset.fieldPath = spec.path;

  const row = document.createElement('div');
  row.className = 'field__label-row';
  const label = document.createElement('label');
  label.className = 'field__label';
  const inputId = `field-${spec.path.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  label.htmlFor = inputId;
  label.textContent = spec.label;
  const count = document.createElement('span');
  count.className = 'field__count';
  count.setAttribute('aria-hidden', 'true');
  row.append(label, count);

  let control;
  if (spec.multiline) {
    control = document.createElement('textarea');
    control.rows = spec.rows || 2;
    if (spec.size === 'body') control.classList.add('field__control--body');
    if (spec.size === 'tall') control.classList.add('field__control--tall');
  } else {
    control = document.createElement('input');
    control.type = 'text';
  }
  control.className = 'field__control';
  control.id = inputId;
  control.dataset.path = spec.path;
  control.maxLength = spec.max;
  control.spellcheck = false;
  control.autocomplete = 'off';
  if (spec.placeholder) control.placeholder = spec.placeholder;

  wrap.append(row, control);
  if (spec.hint) {
    const hint = document.createElement('p');
    hint.className = 'field__hint';
    hint.textContent = spec.hint;
    wrap.appendChild(hint);
  }
  const error = document.createElement('p');
  error.className = 'field__error';
  error.hidden = true;
  wrap.appendChild(error);

  fieldRefs.set(spec.path, { field: wrap, input: control, count, spec });
  return wrap;
}

function createGroup(spec) {
  const wrapper = document.createElement('div');
  wrapper.className = 'subgroup';
  const head = document.createElement('div');
  head.className = 'subgroup__head';
  const title = document.createElement('h3');
  title.className = 'subgroup__title';
  title.textContent = spec.title;
  const badge = document.createElement('span');
  badge.className = 'subgroup__badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.textContent = spec.badge;
  head.append(title, badge);
  const fields = document.createElement('div');
  fields.className = 'fields';
  for (const child of spec.fields) fields.appendChild(createField(child));
  wrapper.append(head, fields);
  return wrapper;
}

function createSettingsPanel() {
  const wrap = document.createElement('div');
  wrap.className = 'settings-panel';

  const toggles = document.createElement('div');
  toggles.className = 'toggle-list';
  const toggleSpecs = [
    {
      path: 'settings.showCountdown',
      title: '显示圣诞倒计时',
      desc: '自动计算到下一个 12 月 25 日。圣诞节当天会显示你写的节日祝福。',
    },
    {
      path: 'settings.snowfall',
      title: '开启页面飘雪与水晶球飘雪',
      desc: '关闭后页面会更安静、更省电；也可以随时回来重新打开。',
    },
  ];
  for (const item of toggleSpecs) {
    const label = document.createElement('label');
    label.className = 'toggle';
    const text = document.createElement('span');
    text.className = 'toggle__text';
    const strong = document.createElement('strong');
    strong.textContent = item.title;
    const small = document.createElement('small');
    small.textContent = item.desc;
    text.append(strong, small);
    const switchWrap = document.createElement('span');
    switchWrap.className = 'switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.path = item.path;
    input.setAttribute('aria-label', item.title);
    const track = document.createElement('i');
    track.setAttribute('aria-hidden', 'true');
    switchWrap.append(input, track);
    label.append(text, switchWrap);
    toggles.appendChild(label);
  }
  wrap.appendChild(toggles);

  const tip = document.createElement('div');
  tip.className = 'settings-tip';
  const strong = document.createElement('strong');
  strong.textContent = '恢复初始文案：';
  tip.append(
    strong,
    document.createTextNode('会把所有栏目换回初始模板。恢复后仍需点击右上角「发布更新」，访客才会看到变化；发布前你可以随时用「撤销更改」返回。'),
  );
  wrap.appendChild(tip);

  const resetButton = document.createElement('button');
  resetButton.type = 'button';
  resetButton.className = 'btn-admin';
  resetButton.id = 'resetDefaultsBtn';
  resetButton.style.marginTop = '14px';
  resetButton.textContent = '恢复初始文案';
  wrap.appendChild(resetButton);

  const meta = document.createElement('p');
  meta.className = 'settings-meta';
  meta.innerHTML = '当前发布：第 <strong id="versionNumber">1</strong> 版 · <span id="versionTime">刚刚</span>';
  wrap.appendChild(meta);

  return wrap;
}

function renderEditor() {
  fieldRefs.clear();
  const fragment = document.createDocumentFragment();
  for (const panel of PANELS) {
    const section = document.createElement('section');
    section.className = 'panel';
    section.dataset.panel = panel.id;
    section.hidden = panel.id !== state.panel;
    section.setAttribute('aria-labelledby', `panel-title-${panel.id}`);

    const head = document.createElement('header');
    head.className = 'panel__head';
    const no = document.createElement('span');
    no.className = 'panel__no';
    no.setAttribute('aria-hidden', 'true');
    no.textContent = panel.no;
    const textWrap = document.createElement('div');
    const title = document.createElement('h2');
    title.id = `panel-title-${panel.id}`;
    title.textContent = panel.title;
    const desc = document.createElement('p');
    desc.textContent = panel.desc;
    textWrap.append(title, desc);
    head.append(no, textWrap);
    section.appendChild(head);

    if (panel.settings) {
      section.appendChild(createSettingsPanel());
    } else {
      const fields = document.createElement('div');
      fields.className = 'fields';
      for (const spec of panel.fields) {
        if (spec.kind === 'group') fields.appendChild(createGroup(spec));
        else fields.appendChild(createField(spec));
      }
      section.appendChild(fields);
    }
    fragment.appendChild(section);
  }
  const footnote = document.createElement('p');
  footnote.className = 'editor__footnote';
  footnote.appendChild(makeIcon('ai-spark'));
  const footnoteText = document.createElement('span');
  footnoteText.textContent = '改动会先保存在此浏览器里成为草稿；点击「发布更新」后才会出现在网站上。';
  footnote.appendChild(footnoteText);
  fragment.appendChild(footnote);
  els.editor.replaceChildren(fragment);
  updateSettingsMeta();
}

function renderForm() {
  if (!state.draft) return;
  for (const [path, ref] of fieldRefs.entries()) {
    const value = readPath(state.draft, path);
    ref.input.value = typeof value === 'string' ? value : '';
    updateFieldCount(ref);
    clearFieldError(path);
  }
  for (const input of $$('input[type="checkbox"][data-path]', els.editor)) {
    input.checked = Boolean(readPath(state.draft, input.dataset.path));
  }
  updateSettingsMeta();
}

function updateSettingsMeta() {
  const versionEl = byId('versionNumber');
  const timeEl = byId('versionTime');
  if (versionEl) versionEl.textContent = String(state.serverVersion || 1);
  if (timeEl) timeEl.textContent = formatDateTime(state.serverUpdatedAt);
}

function updateFieldCount(ref) {
  const length = ref.input.value.length;
  ref.count.textContent = `${length} / ${ref.spec.max}`;
  ref.count.classList.toggle('is-near', length >= ref.spec.max * 0.9);
}

function clearFieldError(path) {
  const ref = fieldRefs.get(path);
  if (!ref) return;
  ref.field.classList.remove('is-error');
  const error = $('.field__error', ref.field);
  if (error) {
    error.hidden = true;
    error.textContent = '';
  }
}

function clearAllFieldErrors() {
  for (const ref of fieldRefs.values()) {
    ref.field.classList.remove('is-error');
    const error = $('.field__error', ref.field);
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
  }
}

function markFieldErrors(issues) {
  clearAllFieldErrors();
  let firstInput = null;
  for (const issue of issues || []) {
    const ref = fieldRefs.get(issue.path);
    if (!ref) continue;
    ref.field.classList.add('is-error');
    const error = $('.field__error', ref.field);
    if (error) {
      error.textContent = issue.message || '请检查这项内容。';
      error.hidden = false;
    }
    if (!firstInput) firstInput = ref.input;
  }
  if (firstInput) {
    const panel = firstInput.closest('.panel');
    if (panel && panel.dataset.panel !== state.panel) setPanel(panel.dataset.panel, { scroll: true });
    firstInput.focus({ preventScroll: false });
  }
  return Boolean(firstInput);
}

/* ─────────────────────────── 栏目切换与导航 ─────────────────────────── */

function buildNavigation() {
  const sideFragment = document.createDocumentFragment();
  const mobileFragment = document.createDocumentFragment();
  for (const panel of PANELS) {
    const side = document.createElement('button');
    side.type = 'button';
    side.className = 'side-nav__item';
    side.dataset.panel = panel.id;
    const no = document.createElement('span');
    no.className = 'side-nav__no';
    no.textContent = panel.no;
    const label = document.createElement('span');
    label.textContent = panel.title;
    side.append(no, label);
    sideFragment.appendChild(side);

    const mobile = document.createElement('button');
    mobile.type = 'button';
    mobile.className = 'mobile-tab';
    mobile.dataset.panel = panel.id;
    const mobileNo = document.createElement('span');
    mobileNo.className = 'mobile-tab__no';
    mobileNo.textContent = panel.no;
    const mobileLabel = document.createElement('span');
    mobileLabel.textContent = panel.shortTitle;
    mobile.append(mobileNo, mobileLabel);
    mobileFragment.appendChild(mobile);
  }
  els.sideNav.replaceChildren(sideFragment);
  els.mobileTabs.replaceChildren(mobileFragment);

  const handleNav = (event) => {
    const button = event.target.closest('button[data-panel]');
    if (button) setPanel(button.dataset.panel, { scroll: true });
  };
  els.sideNav.addEventListener('click', handleNav);
  els.mobileTabs.addEventListener('click', handleNav);
  syncNav();
}

function syncNav() {
  for (const button of $$('[data-panel]', els.sideNav)) {
    const active = button.dataset.panel === state.panel;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  for (const button of $$('[data-panel]', els.mobileTabs)) {
    const active = button.dataset.panel === state.panel;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function setPanel(panelId, { scroll = false } = {}) {
  if (!PANELS.some((panel) => panel.id === panelId)) return;
  state.panel = panelId;
  for (const section of $$('.panel', els.editor)) section.hidden = section.dataset.panel !== panelId;
  syncNav();
  schedulePreview();
  const activeTab = $(`.mobile-tab[data-panel="${panelId}"]`, els.mobileTabs);
  if (activeTab && typeof activeTab.scrollIntoView === 'function') {
    activeTab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
  }
  if (scroll) {
    const top = els.editor.getBoundingClientRect().top + window.scrollY - (window.innerWidth <= 980 ? 112 : 86);
    if (window.scrollY > top) {
      window.scrollTo({ top: Math.max(0, top), behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
    }
  }
}

/* ─────────────────────────── 草稿、状态与预览 ─────────────────────────── */

function evaluateDirty() {
  const dirty = Boolean(state.draft && state.serverContent) && JSON.stringify(state.draft) !== JSON.stringify(state.serverContent);
  state.dirty = dirty;
  return dirty;
}

function setSaveStatus(kind, text) {
  els.saveStatus.className = `save-status is-${kind}`;
  els.saveStatusText.textContent = text;
}

function updateDirtyUI() {
  if (state.saving) {
    setSaveStatus('saving', '正在发布…');
    els.publishBtn.disabled = true;
    els.publishLabel.textContent = '正在发布…';
    els.revertBtn.hidden = true;
    return;
  }
  if (state.saveError) {
    setSaveStatus('error', '发布失败，请重试');
  } else if (state.dirty) {
    setSaveStatus('dirty', '有未保存修改');
  } else {
    setSaveStatus('clean', '已发布');
  }
  els.publishBtn.disabled = !state.dirty;
  els.publishLabel.textContent = state.dirty ? '发布更新' : '已是最新';
  els.revertBtn.hidden = !state.dirty;
  els.revertBtn.disabled = state.saving;
}

function persistDraftNow() {
  window.clearTimeout(saveDraftTimer);
  if (!state.draft || !state.serverContent) return;
  if (!evaluateDirty()) {
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    window.localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ baseVersion: state.serverVersion, savedAt: Date.now(), content: state.draft }),
    );
  } catch {
    /* 浏览器禁用本地存储时不影响保存到服务器 */
  }
}

function scheduleDraftPersist() {
  window.clearTimeout(saveDraftTimer);
  saveDraftTimer = window.setTimeout(persistDraftNow, 320);
}

function sendPreview() {
  if (!state.draft || !els.previewFrame || !els.previewFrame.contentWindow) return;
  try {
    els.previewFrame.contentWindow.postMessage(
      { type: 'snowletter:preview', content: state.draft, panel: state.panel },
      window.location.origin,
    );
  } catch {
    /* 预览 iframe 尚未准备好时，等它发送 ready 消息后会再次发送 */
  }
}

function schedulePreview() {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(sendPreview, 70);
}

function fitPreview() {
  if (!els.phoneScreen || !els.previewFrame) return;
  const width = els.phoneScreen.clientWidth;
  if (!width) return;
  els.previewFrame.style.transform = `scale(${width / 390})`;
}

function afterDraftChanged({ persist = true, preview = true } = {}) {
  state.saveError = false;
  evaluateDirty();
  updateDirtyUI();
  if (preview) schedulePreview();
  if (persist) scheduleDraftPersist();
}

function handleEditorInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches('[data-path]')) return;
  const path = target.dataset.path;
  if (!state.draft) return;
  const value = target.type === 'checkbox' ? target.checked : target.value;
  setPath(state.draft, path, value);
  if (target.type !== 'checkbox') {
    const ref = fieldRefs.get(path);
    if (ref) {
      if (target.value.length > ref.spec.max) target.value = target.value.slice(0, ref.spec.max);
      setPath(state.draft, path, target.value);
      updateFieldCount(ref);
    }
    clearFieldError(path);
  }
  if (state.pendingDraft) {
    state.pendingDraft = null;
    els.draftBanner.hidden = true;
  }
  afterDraftChanged();
}

/* ─────────────────────────── 本地草稿恢复 ─────────────────────────── */

function coerceLike(template, value) {
  if (Array.isArray(template)) {
    if (!Array.isArray(value) || value.length !== template.length) return null;
    const out = [];
    for (let i = 0; i < template.length; i += 1) {
      const item = coerceLike(template[i], value[i]);
      if (item === null) return null;
      out.push(item);
    }
    return out;
  }
  if (template && typeof template === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const out = {};
    for (const key of Object.keys(template)) {
      const item = coerceLike(template[key], value[key]);
      if (item === null) return null;
      out[key] = item;
    }
    return out;
  }
  if (typeof template === 'boolean') return typeof value === 'boolean' ? value : null;
  if (typeof template === 'string') return typeof value === 'string' ? value : null;
  return null;
}

function inspectStoredDraft() {
  state.pendingDraft = null;
  let raw = null;
  try {
    raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
  } catch {
    return;
  }
  if (!raw) {
    els.draftBanner.hidden = true;
    return;
  }
  try {
    const stored = JSON.parse(raw);
    const coerced = coerceLike(state.serverContent, stored.content);
    if (!coerced || JSON.stringify(coerced) === JSON.stringify(state.serverContent)) {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      els.draftBanner.hidden = true;
      return;
    }
    state.pendingDraft = { content: coerced, savedAt: stored.savedAt || Date.now() };
    els.draftBannerText.textContent = `发现 ${formatDateTime(state.pendingDraft.savedAt)} 保存的未发布草稿，要恢复它吗？`;
    els.draftBanner.hidden = false;
  } catch {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    els.draftBanner.hidden = true;
  }
}

function restorePendingDraft() {
  if (!state.pendingDraft) return;
  state.draft = deepClone(state.pendingDraft.content);
  state.pendingDraft = null;
  els.draftBanner.hidden = true;
  state.saveError = false;
  renderForm();
  afterDraftChanged();
  showToast('已恢复上次的草稿，检查后记得点击「发布更新」。');
}

function discardPendingDraft() {
  state.pendingDraft = null;
  els.draftBanner.hidden = true;
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  showToast('已丢弃上次保存的草稿。');
}

/* ─────────────────────────── 发布、撤销、恢复默认 ─────────────────────────── */

async function publishDraft() {
  if (state.saving || !state.authenticated) return;
  if (!evaluateDirty()) {
    updateDirtyUI();
    showToast('当前内容已经是最新发布状态。');
    return;
  }
  persistDraftNow();
  state.saving = true;
  state.saveError = false;
  updateDirtyUI();
  try {
    const data = await api('/api/admin/content', { method: 'PUT', body: { content: state.draft } });
    state.serverContent = data.content;
    state.serverVersion = data.version;
    state.serverUpdatedAt = data.updatedAt;
    state.draft = deepClone(data.content);
    state.pendingDraft = null;
    els.draftBanner.hidden = true;
    state.saving = false;
    state.saveError = false;
    evaluateDirty();
    renderForm();
    updateDirtyUI();
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    sendPreview();
    showToast(data.changed ? '发布成功，网站内容和手机预览已经同步更新。' : '内容没有变化，无需重复发布。');
  } catch (error) {
    state.saving = false;
    state.saveError = true;
    updateDirtyUI();
    if (error.status === 401) {
      await handleSessionExpired(error.message);
      return;
    }
    if (error.status === 422) {
      const focused = markFieldErrors(error.issues || []);
      showToast(focused ? '有内容需要调整：请查看红色提示，然后再发布。' : error.message, 'error');
    } else {
      showToast(error.message || '发布失败，请稍后再试。', 'error');
    }
  }
}

function openConfirm({ title, message, okText = '确认', danger = true }) {
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  els.confirmOk.textContent = okText;
  els.confirmOk.classList.toggle('btn-admin--danger', danger);
  els.confirmOk.classList.toggle('btn-admin--primary', !danger);
  if (typeof els.confirmDialog.showModal === 'function') els.confirmDialog.showModal();
  else els.confirmDialog.setAttribute('open', '');
  return new Promise((resolve) => {
    pendingConfirm = resolve;
  });
}

function resolveConfirm(result) {
  const resolve = pendingConfirm;
  pendingConfirm = null;
  if (els.confirmDialog.open) els.confirmDialog.close();
  else els.confirmDialog.removeAttribute('open');
  if (resolve) resolve(result);
}

async function handleRevert() {
  if (!state.dirty || state.saving) return;
  const ok = await openConfirm({
    title: '撤销未发布的更改？',
    message: '当前草稿会回到上一次发布的版本，未保存到本地草稿的修改会被丢弃。',
    okText: '撤销更改',
    danger: true,
  });
  if (!ok) return;
  state.draft = deepClone(state.serverContent);
  state.pendingDraft = null;
  state.saveError = false;
  els.draftBanner.hidden = true;
  renderForm();
  afterDraftChanged();
  persistDraftNow();
  showToast('已撤销未发布的更改。');
}

async function handleResetDefaults() {
  if (!state.defaults) return;
  const ok = await openConfirm({
    title: '恢复初始文案？',
    message: '所有栏目会回到初始的圣诞模板，包括你改过的标题、信件、小事、星愿和结尾。恢复后不会立刻对外生效，需要再点击「发布更新」。',
    okText: '恢复初始文案',
    danger: true,
  });
  if (!ok) return;
  state.draft = deepClone(state.defaults);
  state.pendingDraft = null;
  state.saveError = false;
  els.draftBanner.hidden = true;
  renderForm();
  afterDraftChanged();
  const changed = evaluateDirty();
  if (changed) showToast('已恢复初始文案。预览已更新，点击「发布更新」后生效。');
  else showToast('当前已经是初始文案。');
}

/* ─────────────────────────── 会话、登录与密码 ─────────────────────────── */

function setAuthError(element, message) {
  if (!element) return;
  element.textContent = message || '';
  element.hidden = !message;
}

function showAuthLoading() {
  els.authView.hidden = false;
  els.workspace.hidden = true;
  els.authLoading.hidden = false;
  els.setupPanel.hidden = true;
  els.loginPanel.hidden = true;
  state.authenticated = false;
}

function showAuthPanel(which, message = '') {
  els.authView.hidden = false;
  els.workspace.hidden = true;
  els.authLoading.hidden = true;
  els.setupPanel.hidden = which !== 'setup';
  els.loginPanel.hidden = which !== 'login';
  state.authenticated = false;
  setAuthError(els.setupError, '');
  setAuthError(els.loginError, '');
  if (which === 'setup') {
    els.setupForm.reset();
    window.requestAnimationFrame(() => els.setupPassword.focus());
  } else if (which === 'login') {
    if (message) setAuthError(els.loginError, message);
    els.loginForm.reset();
    window.requestAnimationFrame(() => els.loginPassword.focus());
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function setButtonBusy(button, busy, busyText) {
  if (!button) return;
  button.disabled = busy;
  const label = button.querySelector('span');
  if (!label) return;
  if (!button.dataset.idleText) button.dataset.idleText = label.textContent;
  label.textContent = busy ? busyText : button.dataset.idleText;
}

async function enterWorkspace() {
  showAuthLoading();
  try {
    const [contentPayload, defaultsPayload, networkPayload] = await Promise.all([
      api('/api/content'),
      api('/api/admin/defaults'),
      api('/api/admin/network').catch(() => ({ urls: [] })),
    ]);
    state.serverContent = contentPayload.content;
    state.serverVersion = contentPayload.version;
    state.serverUpdatedAt = contentPayload.updatedAt;
    state.defaults = defaultsPayload.content;
    state.draft = deepClone(contentPayload.content);
    state.saveError = false;
    state.saving = false;
    state.authenticated = true;
    state.dirty = false;
    renderNetworkUrls(networkPayload.urls || []);
    renderEditor();
    renderForm();
    inspectStoredDraft();
    updateDirtyUI();
    setPanel(state.panel || 'base');
    els.authView.hidden = true;
    els.workspace.hidden = false;
    window.requestAnimationFrame(() => {
      fitPreview();
      sendPreview();
    });
    document.title = '内容后台 · 雪夜来信';
  } catch (error) {
    if (error.status === 401) {
      state.authenticated = false;
      showAuthPanel('login', '登录已过期，请重新输入后台密码。');
    } else {
      showAuthPanel('login', error.message || '后台暂时无法打开，请稍后再试。');
    }
  }
}

async function handleSessionExpired(message) {
  persistDraftNow();
  for (const dialog of [els.passwordDialog, els.confirmDialog]) {
    if (dialog.open) dialog.close();
  }
  pendingConfirm = null;
  state.saving = false;
  state.authenticated = false;
  showAuthPanel('login', message || '登录已过期，请重新输入后台密码。');
}

async function bootSession() {
  showAuthLoading();
  try {
    const session = await api('/api/admin/session');
    if (!session.configured) {
      showAuthPanel('setup');
    } else if (session.authenticated) {
      await enterWorkspace();
    } else {
      showAuthPanel('login');
    }
  } catch (error) {
    showAuthPanel('login', error.message || '连接不上后台服务，请确认 server.js 正在运行。');
  }
}

async function handleSetupSubmit(event) {
  event.preventDefault();
  const password = els.setupPassword.value;
  const confirm = els.setupConfirm.value;
  setAuthError(els.setupError, '');
  if (password.length < 8) {
    setAuthError(els.setupError, '密码至少需要 8 个字符。');
    els.setupPassword.focus();
    return;
  }
  if (password !== confirm) {
    setAuthError(els.setupError, '两次输入的密码不一样，请再检查一下。');
    els.setupConfirm.focus();
    return;
  }
  setButtonBusy(els.setupSubmit, true, '正在设置…');
  try {
    await api('/api/admin/setup', { method: 'POST', body: { password } });
    els.setupForm.reset();
    setButtonBusy(els.setupSubmit, false, '');
    await enterWorkspace();
  } catch (error) {
    setButtonBusy(els.setupSubmit, false, '');
    if (error.code === 'ALREADY_CONFIGURED') {
      await bootSession();
      return;
    }
    setAuthError(els.setupError, error.message || '设置失败，请稍后再试。');
  }
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  setAuthError(els.loginError, '');
  const password = els.loginPassword.value;
  if (!password) {
    setAuthError(els.loginError, '请先输入后台密码。');
    els.loginPassword.focus();
    return;
  }
  setButtonBusy(els.loginSubmit, true, '正在验证…');
  try {
    await api('/api/admin/login', { method: 'POST', body: { password } });
    els.loginForm.reset();
    setButtonBusy(els.loginSubmit, false, '');
    await enterWorkspace();
  } catch (error) {
    setButtonBusy(els.loginSubmit, false, '');
    setAuthError(els.loginError, error.message || '登录失败，请稍后再试。');
    els.loginPassword.focus();
    els.loginPassword.select();
  }
}

async function handleLogout() {
  const ok = await openConfirm({
    title: '退出内容后台？',
    message: state.dirty ? '你有未发布的修改，会作为本地草稿保留在此浏览器。下次登录后可以恢复它。' : '下次进入后台需要重新输入密码。',
    okText: '退出登录',
    danger: false,
  });
  if (!ok) return;
  if (state.dirty) persistDraftNow();
  try {
    await api('/api/admin/logout', { method: 'POST' });
  } catch (error) {
    if (error.status !== 401) {
      showToast(error.message || '退出失败，请检查网络后再试。', 'error');
      return;
    }
  }
  state.authenticated = false;
  state.pendingDraft = null;
  els.draftBanner.hidden = true;
  showAuthPanel('login');
  showToast('已退出登录。');
}

function openPasswordDialog() {
  els.passwordForm.reset();
  setAuthError(els.passwordError, '');
  for (const input of [els.currentPassword, els.newPassword, els.confirmPassword]) input.type = 'password';
  for (const button of $$('[data-toggle-password]', els.passwordDialog)) button.textContent = '显示';
  if (typeof els.passwordDialog.showModal === 'function') els.passwordDialog.showModal();
  else els.passwordDialog.setAttribute('open', '');
  window.requestAnimationFrame(() => els.currentPassword.focus());
}

async function handlePasswordSubmit(event) {
  event.preventDefault();
  setAuthError(els.passwordError, '');
  const currentPassword = els.currentPassword.value;
  const newPassword = els.newPassword.value;
  const confirmPassword = els.confirmPassword.value;
  if (!currentPassword) {
    setAuthError(els.passwordError, '请输入当前密码。');
    els.currentPassword.focus();
    return;
  }
  if (newPassword.length < 8) {
    setAuthError(els.passwordError, '新密码至少需要 8 个字符。');
    els.newPassword.focus();
    return;
  }
  if (newPassword !== confirmPassword) {
    setAuthError(els.passwordError, '两次输入的新密码不一样。');
    els.confirmPassword.focus();
    return;
  }
  if (newPassword === currentPassword) {
    setAuthError(els.passwordError, '新密码不能和当前密码相同。');
    els.newPassword.focus();
    return;
  }
  els.passwordSubmit.disabled = true;
  els.passwordSubmit.textContent = '正在保存…';
  try {
    await api('/api/admin/password', { method: 'POST', body: { currentPassword, newPassword } });
    els.passwordDialog.close();
    showToast('后台密码已更新，其他设备上的登录已经失效。');
  } catch (error) {
    if (error.status === 401) {
      els.passwordDialog.close();
      await handleSessionExpired(error.message);
      return;
    }
    setAuthError(els.passwordError, error.message || '修改失败，请稍后再试。');
  } finally {
    els.passwordSubmit.disabled = false;
    els.passwordSubmit.textContent = '保存新密码';
  }
}

function renderNetworkUrls(urls) {
  const ordered = [...urls].sort((a, b) => {
    const score = (item) => (item.label === '同一 Wi-Fi' ? 0 : item.label === '公网地址' ? 1 : 2);
    return score(a) - score(b);
  });
  if (!ordered.length) {
    const empty = document.createElement('p');
    empty.className = 'lan-empty';
    empty.textContent = '没有检测到可用的局域网地址，请通过 localhost 访问。';
    els.lanUrls.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const item of ordered.slice(0, 4)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'lan-url';
    button.dataset.url = item.url;
    button.title = `点击复制：${item.url}`;
    const url = document.createElement('span');
    url.textContent = item.url.replace(/^https?:\/\//, '');
    url.style.fontFamily = 'var(--serif-en)';
    const action = document.createElement('span');
    action.textContent = item.label === '同一 Wi-Fi' ? '手机 · 复制' : '复制';
    button.append(url, action);
    fragment.appendChild(button);
  }
  els.lanUrls.replaceChildren(fragment);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy copy */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ─────────────────────────── 全局事件 ─────────────────────────── */

function bindEvents() {
  els.setupForm.addEventListener('submit', handleSetupSubmit);
  els.loginForm.addEventListener('submit', handleLoginSubmit);
  els.passwordForm.addEventListener('submit', handlePasswordSubmit);
  els.editor.addEventListener('input', handleEditorInput);
  els.publishBtn.addEventListener('click', publishDraft);
  els.revertBtn.addEventListener('click', handleRevert);
  els.passwordBtn.addEventListener('click', openPasswordDialog);
  els.logoutBtn.addEventListener('click', handleLogout);
  els.restoreDraftBtn.addEventListener('click', restorePendingDraft);
  els.discardDraftBtn.addEventListener('click', discardPendingDraft);
  els.confirmOk.addEventListener('click', () => resolveConfirm(true));
  els.confirmCancel.addEventListener('click', () => resolveConfirm(false));
  els.confirmDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    resolveConfirm(false);
  });
  els.confirmDialog.addEventListener('close', () => {
    if (pendingConfirm) resolveConfirm(false);
  });

  // 显示 / 隐藏密码
  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-toggle-password]');
    if (!toggle) return;
    const input = byId(toggle.dataset.togglePassword);
    if (!input) return;
    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    toggle.textContent = willShow ? '隐藏' : '显示';
    toggle.setAttribute('aria-label', willShow ? '隐藏密码' : '显示密码');
    input.focus();
  });

  // 关闭对话框（按钮 / 点击遮罩）
  document.addEventListener('click', (event) => {
    const closer = event.target.closest('[data-close-dialog]');
    if (closer) {
      const dialog = closer.closest('dialog');
      if (dialog) dialog.close();
      return;
    }
    if (event.target instanceof HTMLDialogElement && event.target.open) {
      const rect = event.target.getBoundingClientRect();
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!inside) event.target.close();
    }
  });

  // 点击局域网地址复制
  els.lanUrls.addEventListener('click', async (event) => {
    const button = event.target.closest('.lan-url');
    if (!button) return;
    const ok = await copyText(button.dataset.url);
    showToast(ok ? '已复制手机访问地址，发给手机或直接在手机浏览器粘贴打开。' : `请手动复制：${button.dataset.url}`, ok ? 'success' : 'error');
  });

  // 设置页「恢复初始文案」按钮（面板是动态生成的，使用事件委托）
  els.editor.addEventListener('click', (event) => {
    if (event.target.closest('#resetDefaultsBtn')) handleResetDefaults();
  });

  // 保存快捷键 Ctrl / Cmd + S
  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      if (!state.authenticated) return;
      if (els.passwordDialog.open || els.confirmDialog.open) return;
      event.preventDefault();
      publishDraft();
    }
  });

  // 实时预览 iframe 发来的 ready 消息
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (!els.previewFrame || event.source !== els.previewFrame.contentWindow) return;
    if (event.data && event.data.type === 'snowletter:preview-ready') sendPreview();
  });
  els.previewFrame.addEventListener('load', () => {
    fitPreview();
    sendPreview();
  });

  // 离开前提醒，并同步保存本地草稿
  window.addEventListener('beforeunload', (event) => {
    if (!state.authenticated) return;
    if (state.dirty) persistDraftNow();
    if (state.dirty && !state.saving) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.authenticated && state.dirty) persistDraftNow();
  });

  // 预览手机缩放
  window.addEventListener('resize', () => {
    fitPreview();
    if (window.innerWidth <= 900) window.clearTimeout(previewTimer);
  });
  if ('ResizeObserver' in window && els.phoneScreen) {
    new ResizeObserver(fitPreview).observe(els.phoneScreen);
  }
}

async function init() {
  buildNavigation();
  bindEvents();
  await bootSession();
}

init();
