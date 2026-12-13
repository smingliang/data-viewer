// npm run check；直接测试部署时使用的浏览器 ESM 包，不需要网络或 DOM。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA_FORMATS, ParseError, cellText, detectFormat, formatFromFileName,
  highlight, parse, parseJSON, parseYAML, serialize, serializeOriginal,
  stats, stripJsonc, toRows,
} from '../public/parsers.js';
import { SAMPLES } from '../public/samples.js';

test('示例按内容及文件名识别，原格式重新解析后数据相同', () => {
  for (const { name, text } of Object.values(SAMPLES)) {
    const format = formatFromFileName(name);
    assert.ok(format, name);
    assert.equal(detectFormat(text), format, name);
    const parsed = parse(format, text);
    assert.equal(parsed.hasData, DATA_FORMATS.has(format));
    const formatted = serializeOriginal(parsed, format, 4);
    if (!parsed.hasData) {
      assert.equal(formatted, text);
      continue;
    }
    const again = parse(format, formatted);
    assert.deepEqual(again.data, parsed.data, name);
    assert.equal(again.docs, parsed.docs, name);
  }
});

test('自动识别标量、BOM、TSV、错误 YAML 和扩展名', () => {
  for (const value of ['true', 'false', 'null', '-1.23', '"hello"']) {
    assert.equal(detectFormat(value), 'json');
  }
  assert.equal(detectFormat('just a note'), 'text');
  assert.equal(detectFormat('# todo\n\n- [ ] task'), 'markdown');
  assert.equal(detectFormat('[文档](https://example.com)'), 'markdown');
  assert.equal(detectFormat('{name: hello}'), 'yaml');
  assert.equal(detectFormat('name\tcity\nAda\t杭州'), 'tsv');
  assert.equal(detectFormat('# config\napi:\n  ports: ['), 'yaml');
  assert.equal(detectFormat('name: ok', 'A.JSONC'), 'json');
  assert.equal(formatFromFileName('https://example.com/app.YML?raw=true'), 'yaml');
  assert.equal(formatFromFileName('file.__proto__'), null);
  assert.deepEqual(parse('json', '\uFEFF{"name": "ok"}').data, { name: 'ok' });
  assert.equal(parse('yaml', '   \n').hasData, false);
});

test('JSONC 保留字符串中的注释符号，接受尾逗号并保留错误位置', () => {
  const jsonc = '// source\n{"url": "https://a.example/*x*/", "values": [1, 2,], /* note */}';
  assert.equal(detectFormat(jsonc), 'json');
  assert.equal(stripJsonc(jsonc).length, jsonc.length);
  assert.deepEqual(parseJSON(jsonc), { url: 'https://a.example/*x*/', values: [1, 2] });
  assert.throws(() => parseJSON('{"a": 1} /*'), { line: 1, column: 10 });
  assert.throws(() => parseJSON('{\n  "a": /*x*/ \n}'), { line: 3, column: 1 });
  for (const bad of ['[,]', '{,}', '[1,,]', '{"x":,}']) {
    assert.throws(() => parseJSON(bad), ParseError);
  }
});

test('JSON Lines 输出逐行记录，错误行号包含空行', () => {
  const source = '{"ok":true}\n\n{"ok":false}\n';
  const parsed = parse('jsonl', source);
  assert.equal(serializeOriginal(parsed, 'jsonl'), '{"ok":true}\n{"ok":false}');
  assert.equal(serialize([[1], [2]], 'jsonl'), '[1]\n[2]');
  assert.throws(() => parse('jsonl', source + '{bad}'), { line: 4 });
});

test('JSON、YAML、TOML 的大整数无舍入，JSON 拒绝非有限数', () => {
  const id = 9007199254740993n;
  const inputs = [
    ['json', '{"id":9007199254740993}'],
    ['yaml', 'id: 9007199254740993'],
    ['toml', 'id = 9007199254740993'],
  ];
  for (const [format, text] of inputs) {
    const { data } = parse(format, text);
    assert.equal(data.id, id);
    assert.equal(cellText(data), '{"id":9007199254740993}');
    assert.equal(parseJSON(serialize(data, 'json')).id, id);
    assert.equal(parseYAML(serialize(data, 'yaml')).data.id, id);
  }
  assert.throws(() => parseJSON('1e9999'), ParseError);
  assert.throws(() => serialize({ n: Infinity }, 'json'), /Infinity/);
  assert.throws(() => serialize({ n: null }, 'toml'), /null/);
});

test('多文档 YAML 保持分隔，支持锚点、别名、合并键和 JSON 互转', () => {
  const source = 'defaults: &d {port: 80}\nweb: {<<: *d, tls: true}\n---\n- a\n- b';
  const parsed = parse('yaml', source);
  assert.equal(parsed.docs, 2);
  assert.deepEqual(parsed.data[0].web, { port: 80, tls: true });
  assert.deepEqual(parseJSON(serialize(parsed.data, 'json-min')), parsed.data);
  const result = serializeOriginal(parsed, 'yaml');
  assert.match(result, /^---$/m);
  assert.deepEqual(parseYAML(result).data, parsed.data);
  const compact = serializeOriginal(parsed, 'yaml-min');
  assert.deepEqual(parseYAML(compact).data, parsed.data);
  assert.equal(parseYAML(compact).docs, 2);
  assert.throws(() => parseYAML('a: 1\na: 2'), { line: 2, column: 1 });
});

test('拒绝循环 YAML 及展开后过大的共享内容，普通别名仍可用', () => {
  assert.throws(() => parseYAML('loop: &a [*a]'), /循环引用/);
  const large = 'a: &a ' + 'x'.repeat(32_768) + '\nb: [' + Array(512).fill('*a').join(',') + ']';
  assert.throws(() => parseYAML(large), /过大/);
  const shared = parseYAML('a: &a {enabled: true}\nb: *a').data;
  assert.deepEqual(shared.a, shared.b);
  assert.deepEqual(parseYAML(serialize(shared, 'yaml')).data, shared);
});

test('CSV/TSV 保留邮编、特殊列名、带引号的换行和额外字段', () => {
  const csv = 'zip,__proto__,name,name\n00123,ok,"a,b","line1\nline2"';
  const parsed = parse('csv', csv);
  assert.equal(parsed.data[0].zip, '00123');
  assert.equal(parsed.data[0].__proto__, 'ok');
  assert.equal(parsed.data[0].name, 'a,b');
  assert.equal(parsed.data[0].name_2, 'line1\nline2');
  assert.ok(parsed.warnings.length);
  assert.deepEqual(parse('csv', serializeOriginal(parsed, 'csv')).data, parsed.data);
  const tsv = parse('tsv', 'a\tb\n01\ttrue\textra');
  assert.deepEqual(tsv.data, [{ a: '01', b: 'true', column_3: 'extra' }]);
  assert.ok(tsv.warnings.length);
  assert.match(serializeOriginal(tsv, 'tsv'), /^a\tb\tcolumn_3/);
});

test('表格包含后段出现的新列，限制稀疏表导出的展开量', () => {
  const rows = [...Array(2000).fill({ a: 1 }), { b: 2 }];
  assert.deepEqual(toRows(rows).cols, ['a', 'b']);
  assert.deepEqual(toRows([null]).cols, ['value']);
  assert.throws(() => serialize(Array.from({ length: 1001 }, (_, i) => ({ [i]: i })), 'csv'), /单元格/);
});

test('极端稀疏表不补齐缺失列，超宽行和重复长表头在解析时受限', () => {
  const sparse = 'id\n' + 'x\n'.repeat(3000) + 'v,'.repeat(4000) + 'end';
  const parsed = parse('csv', sparse);
  assert.equal(parsed.fields.length, 4001);
  assert.equal(parsed.data.length, 3001);
  assert.deepEqual(parsed.data[0], { id: 'x' });
  assert.equal(parsed.data.at(-1).column_4001, 'end');
  assert.throws(() => serializeOriginal(parsed, 'csv'), /单元格/);
  assert.throws(() => parse('tsv', 'a\t'.repeat(16_384) + 'a'), /16,384/);
  assert.throws(() => parse('csv', 'x'.repeat(65_536) + ',a\n' + 'v,v\n'.repeat(257)), /过大/);
});

test('XML 保留文本，格式转换生成单根节点且校验结果', () => {
  const parsed = parse('xml', '<doc flag="true"><zip>00123</zip></doc>');
  assert.equal(parsed.data.doc.zip, '00123');
  assert.equal(parsed.data.doc['@flag'], 'true');
  assert.deepEqual(parse('xml', serialize(parsed.data, 'xml-min')).data, parsed.data);
  assert.deepEqual(parse('xml', serialize({ items: ['a', 'b'] }, 'xml')).data.root.items, ['a', 'b']);
  assert.throws(() => serialize({ 'bad name': 'a' }, 'xml'), /XML/);
  assert.throws(() => parse('xml', '<doc></other>'), ParseError);
});

test('高亮转义不受信任的标签，统计区分正好达到上限和截断', () => {
  for (const format of ['json', 'yaml', 'toml', 'xml', 'text']) {
    const out = highlight('<script>alert(1)</script>', format);
    assert.doesNotMatch(out, /<\/?script>/);
    assert.match(out, /&lt;/);
    const text = 'a: 1\r\nb: true\r\n';
    assert.equal(highlight(text, format).replace(/<\/?span[^>]*>/g, ''), text);
  }
  assert.deepEqual(stats({ a: [1] }, 3), { nodes: 3, depth: 2, truncated: false });
  assert.equal(stats({ a: [1] }, 2).truncated, true);
});
