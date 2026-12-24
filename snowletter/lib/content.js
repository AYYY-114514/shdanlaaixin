/**
 * 雪夜来信 · 内容结构校验
 * 这个模块同时定义了「后台可以改哪些文字」和每一项的字数上限。
 * 新增文案时，只需要修改这个文件与 data/default-content.json，后台表单会自动生成。
 */

export const CONTENT_SPEC = {
  meta: {
    type: 'section',
    fields: {
      brand: { max: 20, multiline: false },
      brandEn: { max: 28, multiline: false },
      year: { max: 8, multiline: false },
      dateLabel: { max: 24, multiline: false },
      weekday: { max: 16, multiline: false },
      pageTitle: { max: 60, multiline: false },
      pageDescription: { max: 160, multiline: true },
    },
  },
  hero: {
    type: 'section',
    fields: {
      eyebrow: { max: 40, multiline: false },
      recipientLabel: { max: 4, multiline: false },
      recipient: { max: 20, multiline: false },
      titleTop: { max: 24, multiline: false },
      titleBottom: { max: 24, multiline: false },
      description: { max: 240, multiline: true },
      primaryLabel: { max: 12, multiline: false },
      secondaryLabel: { max: 12, multiline: false },
      dateCaption: { max: 16, multiline: false },
      globePlaque: { max: 24, multiline: false },
      globeHint: { max: 30, multiline: false },
      scrollHint: { max: 40, multiline: false },
      countdownLabel: { max: 16, multiline: false },
      countdownToday: { max: 24, multiline: false },
    },
  },
  letter: {
    type: 'section',
    fields: {
      eyebrow: { max: 48, multiline: false },
      sectionTitle: { max: 32, multiline: false },
      sectionIntro: { max: 120, multiline: true },
      envelopeTo: { max: 28, multiline: false },
      envelopeHint: { max: 28, multiline: false },
      title: { max: 32, multiline: false },
      greeting: { max: 36, multiline: false },
      body: { max: 1800, multiline: true },
      closing: { max: 180, multiline: true },
      signature: { max: 64, multiline: false },
      date: { max: 40, multiline: false },
      ps: { max: 220, multiline: true },
      closeLabel: { max: 12, multiline: false },
    },
  },
  moments: {
    type: 'section',
    fields: {
      eyebrow: { max: 48, multiline: false },
      title: { max: 32, multiline: false },
      intro: { max: 140, multiline: true },
      progressLabel: { max: 20, multiline: false },
    },
    lists: {
      items: {
        count: 3,
        fields: {
          title: { max: 32, multiline: false },
          text: { max: 110, multiline: true },
          doneLabel: { max: 30, multiline: false },
        },
      },
    },
  },
  wishes: {
    type: 'section',
    fields: {
      eyebrow: { max: 48, multiline: false },
      title: { max: 36, multiline: false },
      intro: { max: 140, multiline: true },
      placeholder: { max: 100, multiline: true },
      placeholderHint: { max: 40, multiline: false },
      selectedHint: { max: 40, multiline: false },
    },
    lists: {
      items: {
        count: 6,
        fields: {
          label: { max: 20, multiline: false },
          text: { max: 100, multiline: true },
        },
      },
    },
  },
  closing: {
    type: 'section',
    fields: {
      marquee: { max: 120, multiline: false },
      eyebrow: { max: 60, multiline: false },
      title: { max: 24, multiline: false },
      titleAccent: { max: 28, multiline: false },
      note: { max: 200, multiline: true },
      signature: { max: 56, multiline: false },
      footerSmall: { max: 90, multiline: false },
      adminLabel: { max: 12, multiline: false },
      backToTopLabel: { max: 16, multiline: false },
    },
  },
  settings: {
    type: 'settings',
    fields: {
      showCountdown: { boolean: true },
      snowfall: { boolean: true },
    },
  },
};

function normalizeText(value, spec, path, issues) {
  if (typeof value !== 'string') {
    issues.push({ path, message: '需要填写文字' });
    return '';
  }

  let text = value.replace(/\r\n?/g, '\n').trim();
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
    issues.push({ path, message: '包含不支持的不可见字符' });
    return '';
  }
  if (!spec.multiline && text.includes('\n')) {
    issues.push({ path, message: '这项内容不能换行' });
    text = text.replace(/\n+/g, ' ');
  }
  if (!text) {
    issues.push({ path, message: '这项内容不能留空' });
  }
  if (text.length > spec.max) {
    issues.push({ path, message: `最多 ${spec.max} 个字符，当前 ${text.length} 个` });
  }
  return text;
}

/**
 * 校验并清洗后台提交的内容。
 * @param {unknown} input
 * @returns {{ ok: boolean, issues: {path: string, message: string}[], value: any }}
 */
export function validateContent(input) {
  const issues = [];
  const output = {};

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, issues: [{ path: '', message: '内容格式不正确' }], value: {} };
  }

  for (const [sectionKey, sectionSpec] of Object.entries(CONTENT_SPEC)) {
    const sourceSection = input[sectionKey];
    if (!sourceSection || typeof sourceSection !== 'object' || Array.isArray(sourceSection)) {
      issues.push({ path: sectionKey, message: '缺少这一组内容' });
      output[sectionKey] = {};
      continue;
    }

    const cleanSection = {};
    for (const [fieldKey, fieldSpec] of Object.entries(sectionSpec.fields)) {
      const path = `${sectionKey}.${fieldKey}`;
      if (fieldSpec.boolean) {
        if (typeof sourceSection[fieldKey] !== 'boolean') {
          issues.push({ path, message: '开关状态不正确' });
          cleanSection[fieldKey] = false;
        } else {
          cleanSection[fieldKey] = sourceSection[fieldKey];
        }
      } else {
        cleanSection[fieldKey] = normalizeText(sourceSection[fieldKey], fieldSpec, path, issues);
      }
    }

    for (const [listKey, listSpec] of Object.entries(sectionSpec.lists || {})) {
      const sourceList = sourceSection[listKey];
      if (!Array.isArray(sourceList) || sourceList.length !== listSpec.count) {
        issues.push({ path: `${sectionKey}.${listKey}`, message: `需要正好 ${listSpec.count} 条内容` });
        cleanSection[listKey] = [];
        continue;
      }
      cleanSection[listKey] = sourceList.map((item, index) => {
        const cleanItem = {};
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          issues.push({ path: `${sectionKey}.${listKey}.${index}`, message: '这一条内容格式不正确' });
          return cleanItem;
        }
        for (const [fieldKey, fieldSpec] of Object.entries(listSpec.fields)) {
          cleanItem[fieldKey] = normalizeText(
            item[fieldKey],
            fieldSpec,
            `${sectionKey}.${listKey}.${index}.${fieldKey}`,
            issues,
          );
        }
        return cleanItem;
      });
    }

    output[sectionKey] = cleanSection;
  }

  return { ok: issues.length === 0, issues, value: output };
}

export function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}
