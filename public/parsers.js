// 纯逻辑：格式识别、解析、序列化、高亮。不依赖 DOM，可在 Node 中测试。
import { yaml, toml, XMLParser, XMLBuilder, XMLValidator, Papa } from './vendor/libs.js';

export const FORMAT_LABEL = {
  json: 'JSON', jsonl: 'JSON Lines', yaml: 'YAML', toml: 'TOML', xml: 'XML',
  csv: 'CSV', tsv: 'TSV', markdown: 'Markdown', text: '纯文本',
};

export const DATA_FORMATS = new Set(['json', 'jsonl', 'yaml', 'toml', 'xml', 'csv', 'tsv']);

const EXT = {
  json: 'json', jsonc: 'json', json5: 'json', geojson: 'json', har: 'json', ipynb: 'json',
  webmanifest: 'json', map: 'json', babelrc: 'json', eslintrc: 'json',
  jsonl: 'jsonl', ndjson: 'jsonl',
  yaml: 'yaml', yml: 'yaml',
  toml: 'toml',
  xml: 'xml', svg: 'xml', plist: 'xml', xsd: 'xml', xsl: 'xml', wsdl: 'xml', rss: 'xml', atom: 'xml', csproj: 'xml',
  csv: 'csv', tsv: 'tsv',
  md: 'markdown', markdown: 'markdown', mdx: 'markdown',
  txt: 'text', log: 'text',
};

export class ParseError extends Error {
  constructor(message, line, column) {
    super(message);
    this.line = line;     // 1-based
    this.column = column; // 1-based
  }
}

// ---------------------------------------------------------------- 识别

export function formatFromFileName(name) {
  if (!name) return null;
  const base = name.split(/[?#]/, 1)[0].split(/[\\/]/).pop().toLowerCase();
  if (base === 'cargo.lock' || base === 'poetry.lock' || base === 'uv.lock') return 'toml';
  if (base === 'pnpm-lock.yaml' || base === '.clang-format') return 'yaml';
  if (base === 'package-lock.json' || base === 'composer.lock') return 'json';
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return Object.hasOwn(EXT, ext) ? EXT[ext] : null;
}

const ok = (fn) => { try { return { ok: true, value: fn() }; } catch (e) { return { ok: false, error: e }; } };

function mdScore(t) {
  const rules = [
    /^#{1,6}\s+\S/m, /^```/m, /\[[^\]\n]+\]\([^)\n]+\)/, /\*\*[^*\n]+\*\*/,
    /^>\s/m, /^\|.+\|\s*$/m, /^\s*\d+\.\s+\S/m,
  ];
  return rules.reduce((n, r) => n + (r.test(t) ? 1 : 0), 0);
}

function looksDelimited(t, delimiter) {
  if (!t.includes(delimiter)) return false;
  const sample = t.split(/\r?\n/, 30).filter((l) => l.trim()).join('\n');
  const r = Papa.parse(sample, { delimiter });
  if (r.data.length < 2) return false;
  const n = r.data[0].length;
  return n >= 2 && r.data.every((row) => row.length === n);
}

const looksToml = (t) =>
  /^[ \t]*\[\[?[\w.\-"' ]+\]\]?[ \t]*$/m.test(t) || /^[ \t]*[\w.\-"]+[ \t]*=[ \t]*\S/m.test(t);

function isJsonl(t) {
  const lines = t.split(/\r?\n/, 50).filter((l) => l.trim());
  return lines.length >= 2 && lines.every((l) => ok(() => JSON.parse(l)).ok);
}

const tomlOptions = { integersAsBigInt: 'asNeeded' };

export function detectFormat(text, fileName) {
  const byName = formatFromFileName(fileName);
  if (byName) return byName;
  const t = text.trim();
  if (!t) return 'text';

  if (/^\/[/*]/.test(t)) return 'json';
  if (/^\[[^\]\n]+\]\([^)]+\)/.test(t)) return 'markdown';
  if (/^\{\s*[\w.-]+:\s/.test(t)) return 'yaml';
  if (t[0] === '{' || t[0] === '[') {
    if (ok(() => JSON.parse(t)).ok) return 'json';
    if (isJsonl(t)) return 'jsonl';
    if (t[0] === '[' && looksToml(t) && ok(() => toml.parse(t, tomlOptions)).ok) return 'toml';
    return 'json'; // 很可能是写错的 JSON，按 JSON 报错更有用
  }
  if (/^(?:"|-?\d|true\b|false\b|null\b)/.test(t)) {
    if (ok(() => JSON.parse(t)).ok) return 'json';
    if (isJsonl(t)) return 'jsonl';
  }
  if (t[0] === '<') return 'xml';
  if (looksToml(t) && ok(() => toml.parse(t, tomlOptions)).ok) return 'toml';

  // 先判断非注释行。这样，即使 YAML 有拼写或缩进错误，也能在解析时给出位置。
  const body = t.replace(/^(?:[ \t]*#[^\n]*\n|[ \t]*\n)+/, '').trimStart();
  if (/^#{1,6}\s/.test(t) && /^-[ \t]+(?:\[[ xX]\]|[^:\n]+(?:\n|$))/.test(body)) return 'markdown';
  if (/^(?:---(?:\s|$)|%YAML\s|-\s|[^\s#:][^:\n]*:(?:\s|$))/.test(body)) return 'yaml';
  if (looksDelimited(t, '\t')) return 'tsv';
  if (looksDelimited(t, ',')) return 'csv';
  if (mdScore(t)) return 'markdown';
  const y = ok(() => parseYAML(t).data);
  if (y.ok && y.value && typeof y.value === 'object') return 'yaml';
  return 'text';
}

// ---------------------------------------------------------------- 解析

/** 去掉 JSONC 的注释与尾逗号（保留换行，保证报错行号不变） */
export function stripJsonc(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && src[i + 1] === '/') {
      const start = i;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      out += ' '.repeat(i - start);
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) {
        const { line, column } = posToLineCol(src, i);
        throw new ParseError('缺少块注释结束符 */', line, column);
      }
      const stop = end + 2;
      out += src.slice(i, stop).replace(/[^\r\n]/g, ' ');
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  // 尾逗号
  let res = '';
  for (let k = 0; k < out.length; k++) {
    const c = out[k];
    if (c === '"') {
      let j = k + 1;
      while (j < out.length && out[j] !== '"') j += out[j] === '\\' ? 2 : 1;
      res += out.slice(k, j + 1);
      k = j;
    } else if (c === ',') {
      let j = k + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] === '}' || out[j] === ']') {
        let prev = k - 1;
        while (prev >= 0 && /\s/.test(out[prev])) prev--;
        if (prev >= 0 && !'[{:'.includes(out[prev])) {
          res += ' ';
          continue;
        }
      }
      res += c;
    } else res += c;
  }
  return res;
}

function posToLineCol(text, pos) {
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  return { line, column: pos - before.lastIndexOf('\n') };
}

function jsonError(e, text) {
  const msg = e.message || String(e);
  let m = msg.match(/line (\d+) column (\d+)/);
  if (m) return new ParseError(msg, +m[1], +m[2]);
  m = msg.match(/position (\d+)/);
  if (m) {
    const { line, column } = posToLineCol(text, +m[1]);
    return new ParseError(msg, line, column);
  }
  // 部分浏览器只返回 “Unexpected token”。先跳过完整的字符串和数字，
  // 再确定哪个位置出现了未知符号或缺失值。
  const tokens = /"(?:\\.|[^"\\\r\n])*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\S/g;
  let prev = '';
  let pos = text.length;
  for (const token of text.matchAll(tokens)) {
    const s = token[0];
    if ((s.length === 1 && !/[{}\[\],:\d]/.test(s)) ||
        (/[,\]}]/.test(s[0]) && (prev === ':' || prev === ',' || (s === ',' && prev === '[')))) {
      pos = token.index;
      break;
    }
    prev = s;
  }
  const { line, column } = posToLineCol(text, pos);
  return new ParseError(msg, line, column);
}

// reviver 的 source 是原始数值文本，避免用已经舍入的 Number 恢复整数。
function reviveNumber(_key, value, context) {
  if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
  if (context?.source && /^-?\d+$/.test(context.source)) return BigInt(context.source);
  if (!Number.isFinite(value)) throw new ParseError('数值超出支持范围，请用引号包裹');
  if (Number.isInteger(value) && !context?.source) {
    throw new ParseError('此浏览器不能精确解析大整数，请升级浏览器或用引号包裹数值');
  }
  return value;
}

export function parseJSON(text) {
  const reviver = /\d{16}|[eE][+-]?\d{3}/.test(text) ? reviveNumber : undefined;
  try {
    return JSON.parse(text, reviver);
  } catch (e) {
    if (e instanceof ParseError) throw e;
    const stripped = stripJsonc(text);
    if (stripped === text) throw jsonError(e, text);
    try { return JSON.parse(stripped, reviver); }
    catch (err) { throw err instanceof ParseError ? err : jsonError(err, stripped); }
  }
}

const yamlSchema = yaml.CORE_SCHEMA.withTags(yaml.mergeTag, {
  ...yaml.intCoreTag,
  resolve(raw, ...args) {
    const n = yaml.intCoreTag.resolve(raw, ...args);
    return typeof n === 'number' && !Number.isSafeInteger(n) ? BigInt(raw) : n;
  },
});
const yamlDumpSchema = yaml.DUMP_SCHEMA.withTags({
  ...yaml.intYaml11Tag,
  identify: (n) => typeof n === 'bigint' || yaml.intYaml11Tag.identify(n),
});

// 别名可能共享子树甚至指向上级。按实际显示和导出时的展开量计算上限。
function checkYamlTree(root) {
  const parents = new Set();
  let nodes = 0;
  let chars = 0;
  function visit(value) {
    if (typeof value === 'string') chars += value.length;
    if (++nodes > 500_000 || chars > 16 * 1024 * 1024 || parents.size > 128) {
      throw new ParseError('YAML 展开后过大或嵌套过深，请减少别名或拆分文件');
    }
    if (value === null || typeof value !== 'object') return;
    if (parents.has(value)) throw new ParseError('YAML 包含循环引用，无法展开为树');
    parents.add(value);
    for (const key of Object.keys(value)) {
      chars += key.length;
      visit(value[key]);
    }
    parents.delete(value);
  }
  visit(root);
}

export function parseYAML(text) {
  try {
    const docs = yaml.loadAll(text, { schema: yamlSchema, maxAliases: 2000 });
    checkYamlTree(docs);
    if (docs.length <= 1) return { data: docs[0] ?? null, docs: docs.length };
    return { data: docs, docs: docs.length };
  } catch (e) {
    if (e instanceof ParseError) throw e;
    const mark = e.mark;
    throw new ParseError(e.reason || e.message, mark ? mark.line + 1 : undefined, mark ? mark.column + 1 : undefined);
  }
}

const xmlOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  allowBooleanAttributes: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  commentPropName: false,
};

const MAX_TABLE_CELLS = 1_000_000;

function parseDelimited(format, text, res) {
  // 按行映射，缺失的尾部列不分配空间。Object.fromEntries 可保留名为 __proto__ 的列。
  const names = new Set();
  const counts = new Map();
  const fields = [];
  const rows = [];
  let headerWidth;
  let ragged = false;
  let cells = 0;
  let keyChars = 0;

  function addColumn(base) {
    let key = base;
    let count = counts.get(base) || 1;
    while (names.has(key)) key = `${base}_${++count}`;
    names.add(key);
    counts.set(base, count);
    fields.push(key);
  }

  Papa.parse(text, {
    skipEmptyLines: true,
    delimiter: format === 'tsv' ? '\t' : '',
    step({ data: row, errors }) {
      if (row.length > 16_384) throw new ParseError('单行超过 16,384 列，请拆分表格');
      const line = headerWidth === undefined ? 1 : rows.length + 2;
      for (const error of errors) {
        if (res.warnings.length >= 5) break;
        res.warnings.push(`第 ${line} 行：${error.message}`);
      }
      if (headerWidth === undefined) {
        headerWidth = row.length;
        row.forEach(addColumn);
        if (row.some((name, i) => fields[i] !== name)) res.warnings.push('重复的列名已自动添加序号');
        return;
      }
      cells += row.length;
      if (cells > MAX_TABLE_CELLS) throw new ParseError('表格超过 100 万个单元格，请拆分后再打开');
      if (row.length !== headerWidth) ragged = true;
      while (fields.length < row.length) addColumn(`column_${fields.length + 1}`);
      // 转换到 JSON 等格式时，每行都会重复列名。按实际存在的列估算展开量。
      rows.push(Object.fromEntries(row.map((value, i) => {
        keyChars += fields[i].length;
        if (keyChars > 16 * 1024 * 1024) throw new ParseError('表格展开后过大，请缩短列名或拆分文件');
        return [fields[i], value];
      })));
    },
  });
  if (ragged) res.warnings.push('部分行与表头列数不同');
  res.data = rows;
  res.fields = fields;
  res.info.push(`${rows.length} 行 × ${fields.length} 列`);
}

/**
 * 解析文本
 * @returns {{ data:any, hasData:boolean, warnings:string[], info:string[] }}
 */
export function parse(format, text) {
  const res = { data: undefined, hasData: false, warnings: [], info: [], docs: 1 };
  text = text.replace(/^\uFEFF/, '');
  if (!text.trim() || !DATA_FORMATS.has(format)) return { ...res, source: text };

  switch (format) {
    case 'json':
      res.data = parseJSON(text);
      break;
    case 'jsonl': {
      const lines = text.split(/\r?\n/);
      res.data = [];
      lines.forEach((l, i) => {
        if (!l.trim()) return;
        try { res.data.push(JSON.parse(l, reviveNumber)); }
        catch (e) {
          const err = jsonError(e, l);
          throw new ParseError(err.message, i + 1, err.column || 1);
        }
      });
      res.info.push(`${res.data.length} 条记录`);
      break;
    }
    case 'yaml': {
      const r = parseYAML(text);
      res.data = r.data;
      res.docs = r.docs;
      if (!r.docs) return { ...res, source: text };
      if (r.docs > 1) res.info.push(`${r.docs} 个 YAML 文档（已合并为数组）`);
      break;
    }
    case 'toml':
      try {
        res.data = toml.parse(text, tomlOptions);
      } catch (e) {
        throw new ParseError(e.message.split('\n')[0], e.line, e.column);
      }
      break;
    case 'xml': {
      if (/<!ENTITY\s/i.test(text)) throw new ParseError('不支持包含自定义实体声明的 XML');
      const v = XMLValidator.validate(text, { allowBooleanAttributes: true });
      if (v !== true) throw new ParseError(v.err.msg, v.err.line, v.err.col);
      res.data = new XMLParser(xmlOptions).parse(text);
      break;
    }
    case 'csv':
    case 'tsv':
      parseDelimited(format, text, res);
      break;
  }
  res.hasData = true;
  return res;
}

// ---------------------------------------------------------------- 序列化

function jsonReplacer(_key, value) {
  if (typeof value === 'bigint') {
    return JSON.rawJSON ? JSON.rawJSON(String(value)) : String(value);
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error('JSON 无法表示 NaN 或 Infinity');
  }
  return value;
}

/** 转换成表格行：数组对象 / 对象的对象 / 原始值数组 */
export function toRows(data) {
  const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
  let rows;
  let keyCol = null;
  if (Array.isArray(data)) {
    if (!data.length) return null;
    if (data.every((r) => !r || typeof r !== 'object' || r instanceof Date)) rows = data.map((v) => ({ value: v }));
    else if (data.every((r) => isPlain(r) || r === null)) rows = data.map((r) => r || {});
    else if (data.every(Array.isArray)) rows = data.map((r) => Object.fromEntries(r.map((v, i) => [String(i), v])));
    else return null;
  } else if (isPlain(data)) {
    const vals = Object.values(data);
    if (vals.length && vals.every(isPlain)) {
      keyCol = '(key)';
      while (vals.some((row) => Object.hasOwn(row, keyCol))) keyCol += '_';
      rows = Object.entries(data).map(([k, v]) => ({ [keyCol]: k, ...v }));
    } else if (vals.length === 1 && Array.isArray(vals[0])) {
      return toRows(vals[0]);
    } else {
      keyCol = 'key';
      rows = Object.entries(data).map(([k, v]) => ({ key: k, value: v }));
    }
  } else return null;

  const cols = [];
  const seen = new Set();
  for (const r of rows) {
    for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  }
  return cols.length ? { cols, rows } : null;
}

export function cellText(v) {
  if (v === null) return 'null';
  if (v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    return JSON.stringify(v, (key, x) =>
      typeof x === 'number' && !Number.isFinite(x) ? String(x) : jsonReplacer(key, x));
  }
  return String(v);
}

export function serialize(data, format, indent = 2) {
  const ind = indent === 'tab' ? '\t' : Number(indent);
  switch (format) {
    case 'json':
      return JSON.stringify(data, jsonReplacer, ind) ?? 'undefined';
    case 'jsonl':
      return (Array.isArray(data) ? data : [data]).map((row) => JSON.stringify(row, jsonReplacer)).join('\n');
    case 'json-min':
      return JSON.stringify(data, jsonReplacer) ?? 'undefined';
    case 'yaml-min':
    case 'yaml':
      return yaml.dump(data, {
        indent: typeof ind === 'number' ? ind : 2,
        lineWidth: -1,
        flowLevel: format === 'yaml-min' ? 0 : -1,
        schema: yamlDumpSchema,
      });
    case 'toml': {
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('TOML 顶层必须是对象（当前数据是数组或原始值）');
      }
      const hasNull = (v) => v === null || (typeof v === 'object' && Object.values(v).some(hasNull));
      if (hasNull(data)) throw new Error('TOML 不支持 null 值');
      return toml.stringify(data);
    }
    case 'xml-min':
    case 'xml': {
      let root = data;
      const keys = root && typeof root === 'object' && !Array.isArray(root) ? Object.keys(root).filter((k) => k !== '?xml') : [];
      if (Array.isArray(data)) root = { root: { item: data } };
      else if (!data || typeof data !== 'object') root = { root: data };
      else if (keys.length !== 1 || Array.isArray(data[keys[0]]) || /^[@#]/.test(keys[0])) root = { root: data };
      const result = new XMLBuilder({
        ...xmlOptions,
        format: format === 'xml',
        suppressBooleanAttributes: false,
        indentBy: typeof ind === 'number' ? ' '.repeat(ind) : '\t',
        suppressEmptyNode: true,
      }).build(root).trim();
      const valid = XMLValidator.validate(result, { allowBooleanAttributes: true });
      if (valid !== true) throw new Error('无法生成有效的 XML，请检查键名和结构');
      return result;
    }
    case 'csv':
    case 'tsv': {
      const t = toRows(data);
      if (!t) throw new Error('当前数据结构无法转换为表格（需要对象数组）');
      return serializeRows(t.cols, t.rows, format);
    }
    default:
      throw new Error(`不支持的输出格式：${format}`);
  }
}

function serializeRows(cols, rows, format) {
  if (cols.length * rows.length > MAX_TABLE_CELLS) throw new Error('表格超过 100 万个单元格，请拆分后再导出');
  const data = rows.map((row) => cols.map((name) => {
    const value = Object.hasOwn(row, name) ? row[name] : '';
    return value === null ? '' : cellText(value);
  }));
  return Papa.unparse({ fields: cols, data }, { delimiter: format === 'tsv' ? '\t' : ',' });
}

/** 保留原格式特有的文档边界、列顺序和逐行记录。 */
export function serializeOriginal(parsed, format, indent = 2) {
  if (parsed.hasData === false) return parsed.source ?? '';
  if ((format === 'yaml' || format === 'yaml-min') && parsed.docs > 1) {
    return parsed.data.map((doc) => serialize(doc, format, indent)).join('---\n');
  }
  if ((format === 'csv' || format === 'tsv') && parsed.fields) {
    return serializeRows(parsed.fields, parsed.data, format);
  }
  return serialize(parsed.data, format, indent);
}

export const EXT_OF = {
  json: 'json', 'json-min': 'json', jsonl: 'jsonl', yaml: 'yaml', toml: 'toml', xml: 'xml', 'xml-min': 'xml',
  csv: 'csv', tsv: 'tsv', markdown: 'md', text: 'txt', html: 'html',
};

// ---------------------------------------------------------------- 高亮

export const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tok = (cls, s) => `<span class="tok-${cls}">${escapeHtml(s)}</span>`;

function hlJSON(src) {
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g;
  let out = '';
  let last = 0;
  for (const m of src.matchAll(re)) {
    out += escapeHtml(src.slice(last, m.index));
    if (m[1]) out += m[2] ? tok('key', m[1]) + tok('punc', m[2]) : tok('str', m[1]);
    else if (m[3]) out += tok('bool', m[3]);
    else if (m[4]) out += tok('null', m[4]);
    else if (m[5]) out += tok('num', m[5]);
    else if (m[6]) out += tok('punc', m[6]);
    else if (m[7]) out += tok('comment', m[7]);
    last = m.index + m[0].length;
  }
  return out + escapeHtml(src.slice(last));
}

function hlScalar(v) {
  const s = v.trim();
  if (!s) return escapeHtml(v);
  const lead = v.slice(0, v.indexOf(s[0]));
  const trail = v.slice(lead.length + s.length);
  let cls = null;
  if (/^(true|false)$/i.test(s)) cls = 'bool';
  else if (/^(null|~)$/i.test(s)) cls = 'null';
  else if (/^[-+]?(\d[\d_]*(\.\d+)?([eE][-+]?\d+)?|0x[\da-f]+|\.inf|\.nan)$/i.test(s)) cls = 'num';
  else if (/^["']/.test(s)) cls = 'str';
  else if (/^[[{]/.test(s)) return escapeHtml(lead) + hlJSON(s) + escapeHtml(trail);
  else cls = 'str';
  return escapeHtml(lead) + tok(cls, s) + escapeHtml(trail);
}

function splitComment(line) {
  // 找到不在引号内的 " #"
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q && line[i - 1] !== '\\') q = null; }
    else if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return [line.slice(0, i), line.slice(i)];
  }
  return [line, ''];
}

function hlYAML(src) {
  return src.replace(/[^\r\n]+/g, (line) => {
    const [code, comment] = splitComment(line);
    const prefix = code.match(/^[ \t]*(?:-[ \t]+)*/)[0];
    const rest = code.slice(prefix.length);
    const key = rest.match(/^(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^:#]+):(?=\s|$)/);
    let html = prefix.replace(/-/g, () => tok('punc', '-'));
    if (key) {
      html += tok('key', key[0].slice(0, -1)) + tok('punc', ':') + hlScalar(rest.slice(key[0].length));
    } else if (/^(---|\.\.\.)\s*$/.test(rest)) html += tok('punc', rest);
    else html += hlScalar(rest);
    return html + (comment ? tok('comment', comment) : '');
  });
}

function hlTOML(src) {
  return src.replace(/[^\r\n]+/g, (line) => {
    const [code, comment] = splitComment(line);
    let m;
    let html;
    if ((m = code.match(/^(\s*)(\[\[?[^\]]+\]\]?)(.*)$/))) html = escapeHtml(m[1]) + tok('section', m[2]) + escapeHtml(m[3]);
    else if ((m = code.match(/^(\s*)([^\s=][^=]*)(=)(.*)$/))) html = escapeHtml(m[1]) + tok('key', m[2]) + tok('punc', m[3]) + hlScalar(m[4]);
    else html = escapeHtml(code);
    return html + (comment ? tok('comment', comment) : '');
  });
}

function hlXML(src) {
  const re = /(<!--[\s\S]*?-->)|(<!\[CDATA\[[\s\S]*?\]\]>)|(<\/?)([\w:.-]+)((?:\s+[\w:.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)(\s*\/?>)|(<\?[\s\S]*?\?>)/g;
  let out = '';
  let last = 0;
  for (const m of src.matchAll(re)) {
    out += escapeHtml(src.slice(last, m.index));
    if (m[1]) out += tok('comment', m[1]);
    else if (m[2]) out += tok('str', m[2]);
    else if (m[7]) out += tok('comment', m[7]);
    else {
      const attrs = m[5].replace(/([\w:.-]+)(\s*=\s*)("[^"]*"|'[^']*')|([\w:.-]+|[\s\S])/g, (all, a, eq, v, other) =>
        a ? tok('attr', a) + tok('punc', eq) + tok('str', v) : escapeHtml(other));
      out += tok('punc', m[3]) + tok('tag', m[4]) + attrs + tok('punc', m[6]);
    }
    last = m.index + m[0].length;
  }
  return out + escapeHtml(src.slice(last));
}

export function highlight(src, format) {
  if (src.length > 400_000) return escapeHtml(src); // 太大时不高亮，保证流畅
  switch (format) {
    case 'json':
    case 'json-min':
    case 'jsonl':
      return hlJSON(src);
    case 'yaml':
      return hlYAML(src);
    case 'toml':
      return hlTOML(src);
    case 'xml':
    case 'xml-min':
      return hlXML(src);
    default:
      return escapeHtml(src);
  }
}

// ---------------------------------------------------------------- 统计

export function stats(data, limit = 2_000_000) {
  let nodes = 0;
  let maxDepth = 0;
  const stack = [[data, 0]];
  while (stack.length && nodes < limit) {
    const [v, d] = stack.pop();
    nodes++;
    if (d > maxDepth) maxDepth = d;
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      for (const k of Object.keys(v)) stack.push([v[k], d + 1]);
    }
  }
  return { nodes, depth: maxDepth, truncated: stack.length > 0 };
}
