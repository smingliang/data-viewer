import { icon, createEditor } from './vendor/ui.js';
import { SAMPLES } from './samples.js';
import { parse, detectFormat, FORMAT_LABEL, EXT_OF, serialize, serializeOriginal, stats } from './parsers.js';
import { readFile, download, loadURL, shareLink, openShare, MAX_BYTES } from './io.js';
import { createTree } from './tree.js';
import { showPreview, showCode, showTable } from './views.js';

const $ = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const visible = (id, show) => { $(id).hidden = !show; };
const label = (id, value) => { $(id).textContent = value; };
const describe = (node, text) => { node.title = text; node.setAttribute('aria-label', text); };
const setSelect = (select, value, target) => {
  $(select).value = value;
  label(target, $(select).selectedOptions[0].textContent);
};
for (const i of all('[data-icon]')) i.replaceWith(icon(i.dataset.icon, Number(i.dataset.size) || 17));
for (const b of all('button[title]')) describe(b, b.title);
for (const [key, sample] of Object.entries(SAMPLES)) {
  const title = key === 'compose' ? 'YAML 多文档' : FORMAT_LABEL[key];
  $('sample-select').add(new Option(title + ' · ' + sample.name, key));
}
if (!/Mac|iPhone|iPad/.test(navigator.platform)) label('shortcut', 'Ctrl K');

let toastTimer;
function toast(text, undo) {
  const el = $('toast'), button = el.querySelector('button');
  el.querySelector('span').textContent = text;
  button.hidden = !undo;
  button.onclick = () => { el.hidden = true; undo?.(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; button.onclick = null; }, undo ? 6500 : 3200);
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制到剪贴板');
    return true;
  } catch {
    toast('复制失败，请允许浏览器访问剪贴板或使用下载');
    return false;
  }
}
function size(bytes) {
  if (bytes < 1024) return bytes + ' B';
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(2) + ' MiB';
}

const tree = createTree($('view-tree'), {
  onSelect(path) { label('path-text', path); $('path-text').title = path; },
  onSearch(i, count) {
    label('search-count', $('search').value ? i + '/' + count : '');
    $('search-prev').disabled = $('search-next').disabled = !count;
  },
  onCopy: copy,
});
let name = '', format = 'yaml', current = 'tree', text = '';
let result, summary, issue, output, timer, pendingSearch, treeLoaded;
let loading = false, dirty = false, example = false;
const editor = createEditor($('editor'), (value, replaced) => {
  text = value;
  if (loading) return;
  if (example || !text || replaced) name = '';
  example = false;
  dirty = Boolean(value);
  $('toast').hidden = true;
  clearTimeout(timer);
  timer = setTimeout(refresh, 160);
}, (row, col) => label('cursor', '行 ' + row + '，列 ' + col), () => example);
const indent = () => Number($('indent').value);
const sourceName = () => name || 'untitled.' + EXT_OF[format];
const sourceFormat = () => $('format-select').value;
function load({ name: fileName = '', text: content, sample = false, type = 'auto', changed = false }, undoable = true) {
  const old = { name, text, sample: example, type: sourceFormat(), changed: dirty };
  loading = true;
  name = fileName;
  example = sample;
  dirty = changed;
  text = content.replace(/\r\n?/g, '\n');
  setSelect('format-select', type, 'format-label');
  setSelect('output-format', 'auto', 'output-label');
  $('search').value = '';
  clearTimeout(pendingSearch);
  editor.open(text);
  loading = false;
  refresh(true);
  if (undoable && old.text && old.text !== text && (!old.sample || !text)) {
    toast(text ? '已替换源数据' : '已清空源数据', () => load(old, false));
  } else visible('toast', false);
}

function refresh(newFile = false) {
  clearTimeout(timer);
  timer = null;
  const bytes = new Blob([text]).size;
  const hasText = Boolean(text.trim());
  const previous = format;
  const auto = sourceFormat() === 'auto';
  format = auto ? (bytes > MAX_BYTES ? 'text' : detectFormat(text, name)) : sourceFormat();
  let plain = ['text','markdown'].includes(format);
  const empty = !hasText;
  if (newFile || previous !== format || empty) {
    current = empty ? 'tree' : plain ? 'preview' : ['csv','tsv'].includes(format) ? 'table' : 'tree';
    setSelect('output-format', 'auto', 'output-label');
  }
  editor.language(bytes > MAX_BYTES ? 'text' : format);
  label('file-name', name || (empty ? '未命名' : sourceName()));
  $('file-name').title = name || '未命名';
  label('detected', FORMAT_LABEL[format]);
  visible('detected', !auto || hasText);
  label('lines', editor.lines.toLocaleString() + ' 行');
  label('size', size(bytes));
  result = issue = summary = null;
  treeLoaded = false;
  tree.reset();
  for (const id of ['view-table','view-preview','code','code-gutter']) $(id).replaceChildren();
  $('page-prev').onclick = $('page-next').onclick = null;
  if (newFile) for (const view of all('.view')) view.scrollTo(0, 0);
  if (hasText) {
    try {
      if (bytes > MAX_BYTES) throw new Error('内容超过 5 MiB，请拆分后再处理');
      result = parse(format, text);
      if (result.hasData) {
        summary = stats(result.data, 500000);
        if (current === 'preview') current = 'tree';
      } else {
        plain = true;
        if (current !== 'code') current = 'preview';
      }
    } catch (e) { issue = e; }
  }
  if (issue && current === 'preview' && !plain) current = 'tree';
  const warning = result?.warnings.join(' · ');
  const status = $('parse-state');
  const ok = result && !warning;
  const statusText = issue ? '解析失败' : warning ? '解析警告' : !result ? '等待输入' : plain ? '已加载' : '解析成功';
  status.className = ok ? 'success' : issue || warning ? 'error' : '';
  status.replaceChildren(icon(ok ? 'CircleCheck' : empty ? 'FileText' : 'CircleAlert', 15), statusText);
  editor.markError(issue?.line);
  const where = issue?.line ? '第 ' + issue.line + ' 行' + (issue.column ? '，第 ' + issue.column + ' 列' : '') + ' · ' : '';
  label('error-bar', issue ? where + issue.message : warning || '');
  visible('error-bar', !!(issue || warning));
  $('error-bar').onclick = () => editor.jump(issue?.line, issue?.column);
  $('btn-format').disabled = !result?.hasData;
  $('btn-minify').disabled = !result?.hasData || !['json','xml','yaml'].includes(format);
  describe($('btn-minify'), format === 'yaml' ? '压缩为紧凑 YAML' : '压缩为单行');
  for (const id of ['copy-input','download-input','btn-share','btn-clear']) $(id).disabled = !text;
  const info = result?.docs > 1 ? [result.docs + ' 个文档'] : result?.info || [];
  label('stats', summary ? [info[0], summary.truncated ? '超过 50 万个节点' :
    summary.nodes.toLocaleString() + ' 个节点 · 深度 ' + summary.depth].filter(Boolean).join(' · ') : '');
  for (const tab of all('[data-view]')) {
    const view = tab.dataset.view;
    tab.hidden = view === 'preview' ? !plain || empty : view !== 'code' && plain && !empty;
  }
  render();
}

function render() {
  output = null;
  const formatChoice = $('output-format').value;
  const dataView = !!result?.hasData;
  for (const tab of all('[data-view]')) {
    const view = tab.dataset.view, active = view === current;
    tab.setAttribute('aria-pressed', active);
    visible('view-' + view, !!result && active);
    if (view !== 'preview') visible(view + '-tools', active && (dataView || view === 'tree'));
  }
  visible('empty', false);
  visible('path-bar', false);
  $('btn-copy').disabled = $('btn-download').disabled = true;
  for (const id of ['expand','collapse','search']) $(id).disabled = !dataView || summary?.truncated;
  const box = $('view-' + current);
  const targetName = current === 'tree' ? 'JSON' : current === 'table' ? 'CSV' :
    current === 'preview' ? '源数据' : '输出';
  describe($('btn-copy'), '复制' + targetName);
  describe($('btn-download'), '下载' + targetName);
  function error(title, detail) {
    box.hidden = true;
    visible('empty', true);
    $('empty').querySelector('strong').textContent = title;
    $('empty').querySelector('p').textContent = detail;
    if (current === 'table') visible('table-tools', false);
  }
  if (issue) return error('无法解析 ' + FORMAT_LABEL[format], '请检查源数据中的错误，或手动选择输入格式。');
  if (!result) return error('等待输入', '粘贴内容、拖入文件，或选择示例数据。');
  try {
    if (current === 'tree') {
      if (summary.truncated) return error('树形视图最多显示 50 万个节点', '请切换到代码视图，或拆分文件。');
      visible('path-bar', true);
      if (!treeLoaded) {
        tree.setData(result.data);
        if ($('search').value) tree.search($('search').value);
        treeLoaded = true;
      }
    } else if (current === 'code') {
      const target = formatChoice === 'auto' ? format : formatChoice;
      const code = !dataView ? text : target === format ? serializeOriginal(result, format, indent())
        : serialize(result.data, target, indent());
      showCode(code, target);
      output = { text: code, format: target };
    } else if (current === 'table') {
      showTable(box, result);
    } else {
      showPreview(box, text, format);
    }
    $('btn-copy').disabled = $('btn-download').disabled = false;
  } catch (e) { error(current === 'table' ? '无法生成表格' : '无法生成输出', e.message); }
}

function changeView(view) {
  if (timer) refresh();
  if (document.querySelector('[data-view="' + view + '"]').hidden) return;
  current = view;
  render();
}
function exportOutput(save) {
  if (timer) refresh();
  if ($('btn-copy').disabled) return;
  try {
    let payload = output;
    if (!payload) {
      const target = current === 'tree' ? 'json' : current === 'table' ? 'csv' : format;
      const value = current === 'preview' ? text : target === format ? serializeOriginal(result, format, indent())
        : serialize(result.data, target, indent());
      payload = { text: value, format: target };
    }
    if (!save) return copy(payload.text);
    const stem = sourceName().replace(/\.[^.]*$/, '');
    download(payload.text, stem + '.' + EXT_OF[payload.format]);
  } catch (e) { toast(e.message); }
}
function formatInput(minify) {
  if (timer) refresh();
  if (!result?.hasData || $(minify ? 'btn-minify' : 'btn-format').disabled) return;
  try {
    const before = { text, name, sample: example, changed: dirty, type: sourceFormat() };
    const value = serializeOriginal(result, minify ? format + '-min' : format, indent());
    if (value === text) return toast('内容已经是目标格式');
    if (format === 'yaml' && sourceFormat() === 'auto' && detectFormat(value, name) !== 'yaml') {
      setSelect('format-select', 'yaml', 'format-label');
    }
    example = false;
    editor.setValue(value);
    refresh();
    toast(minify ? '已压缩' : '已格式化', () => load(before, false));
  } catch (e) { toast(e.message); }
}

$('format-select').onchange = e => { setSelect('format-select', e.target.value, 'format-label'); refresh(true); };
$('indent').onchange = e => {
  setSelect('indent', e.target.value, 'indent-label');
  editor.setIndent(indent());
  if (current === 'code') render();
};
$('output-format').onchange = e => { setSelect('output-format', e.target.value, 'output-label'); render(); };
$('sample-select').onchange = e => { load({ ...SAMPLES[e.target.value], sample: true }); e.target.value = ''; };
$('btn-format').onclick = () => formatInput(false);
$('btn-minify').onclick = () => formatInput(true);
$('btn-clear').onclick = () => { load({ text: '' }); editor.focus(); };
$('btn-wrap').onclick = e => {
  const enabled = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', enabled);
  editor.wrap(enabled);
};
$('copy-input').onclick = () => copy(text);
$('download-input').onclick = () => { if (timer) refresh(); download(text, sourceName()); dirty = false; };
$('btn-copy').onclick = () => exportOutput(false);
$('btn-download').onclick = () => exportOutput(true);
for (const tab of all('[data-view]')) tab.onclick = () => changeView(tab.dataset.view);
$('expand').onclick = () => tree.expandAll();
$('collapse').onclick = () => tree.collapseAll();
$('btn-copy-path').onclick = () => copy($('path-text').textContent);
$('search').oninput = () => {
  clearTimeout(pendingSearch);
  pendingSearch = setTimeout(() => tree.search($('search').value), 100);
};
$('search').onkeydown = e => {
  if (e.isComposing) return;
  if (e.key === 'Enter') tree.step(e.shiftKey ? -1 : 1);
  if (e.key === 'Escape' && $('search').value) {
    e.stopPropagation();
    $('search').value = '';
    tree.search('');
  }
};
$('search-prev').onclick = () => tree.step(-1);
$('search-next').onclick = () => tree.step(1);

// 本地文件和显式的 URL 导入
async function openFile(file) {
  if (!file) return;
  try { load({ name: file.name, text: await readFile(file) }); }
  catch (e) { toast(e.message); }
}
$('btn-open').onclick = () => $('file-input').click();
$('file-input').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
window.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  visible('drop-overlay', true);
});
window.addEventListener('dragleave', e => { if (!e.relatedTarget) visible('drop-overlay', false); });
window.addEventListener('drop', e => {
  visible('drop-overlay', false);
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  if (e.dataTransfer.files.length > 1) return toast('一次只能打开一个文件');
  openFile(e.dataTransfer.files[0]);
});

const dialog = $('url-dialog');
let request;
$('btn-url').onclick = () => { label('url-error', ''); dialog.showModal(); $('url-input').focus(); };
dialog.onclose = () => { request?.abort(); $('url-form').reset(); };
$('url-form').onsubmit = async e => {
  e.preventDefault();
  const submit = e.submitter;
  submit.disabled = true;
  submit.textContent = '正在导入…';
  label('url-error', '');
  request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 16000);
  try {
    const file = await loadURL($('url-input').value.trim(), $('use-proxy').checked, request.signal);
    if (dialog.open) { load(file); dialog.close(); }
  } catch (err) {
    const message = err.name === 'AbortError' ? '请求超时，请稍后重试' :
      err instanceof TypeError ? '请检查链接和跨域权限，或下载文件后在本地打开。' : err.message;
    if (dialog.open) label('url-error', message);
  } finally {
    clearTimeout(timeout);
    request = null;
    submit.disabled = false;
    submit.textContent = '导入';
  }
};

$('btn-share').onclick = async () => {
  if (timer) refresh();
  try {
    $('share-link').value = await shareLink(format, text);
    $('share').showModal();
    $('share-link').select();
  } catch (e) { toast(e.message); }
};
$('copy-link').onclick = async () => {
  if (await copy($('share-link').value)) $('share').close();
  else $('share-link').select();
};
$('share').onclose = () => { $('share-link').value = ''; };
$('btn-help').onclick = () => $('help').showModal();
for (const btn of all('[data-close]')) btn.onclick = () => btn.closest('dialog').close();

function updateTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  document.querySelector('[name=theme-color]').content = dark ? '#10151e' : '#f5f7fb';
  $('btn-theme').replaceChildren(icon(dark ? 'Sun' : 'Moon', 19));
  describe($('btn-theme'), dark ? '切换浅色模式' : '切换深色模式');
}
$('btn-theme').onclick = () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('datalens:theme', root.dataset.theme); } catch { /* 仅本次有效 */ }
  updateTheme();
};
updateTheme();

const workspace = $('workspace'), splitter = $('splitter');
function maximize(pane) {
  workspace.classList.toggle('full', !!pane);
  for (const item of all('.pane')) {
    const button = item.querySelector('.maximize'), active = item === pane;
    item.classList.toggle('active', active);
    describe(button, active ? '恢复双栏' : '最大化' + item.getAttribute('aria-label'));
    button.replaceChildren(icon(active ? 'Minimize' : 'Expand'));
  }
  editor.refresh();
}
for (const button of all('.maximize')) button.onclick = () => {
  maximize(workspace.classList.contains('full') ? null : button.closest('.pane'));
};
function resize(value) {
  const min = Math.min(49, Math.max(30, 33000 / workspace.clientWidth));
  const left = Math.min(100 - min, Math.max(min, value));
  workspace.style.setProperty('--left', left + '%');
  splitter.setAttribute('aria-valuenow', Math.round(left));
}
splitter.onpointerdown = e => {
  splitter.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
};
splitter.onpointermove = e => {
  if (!splitter.hasPointerCapture(e.pointerId)) return;
  const rect = workspace.getBoundingClientRect();
  resize((e.clientX - rect.left) * 100 / rect.width);
};
splitter.onlostpointercapture = () => document.body.classList.remove('resizing');
splitter.ondblclick = () => resize(50);
splitter.onkeydown = e => {
  if (!['ArrowRight','ArrowLeft','Home','End','Enter'].includes(e.key)) return;
  e.preventDefault();
  const value = Number(splitter.getAttribute('aria-valuenow'));
  resize(({ ArrowRight: value + 4, ArrowLeft: value - 4, Home: 30, End: 70, Enter: 50 })[e.key]);
};
window.addEventListener('resize', () => resize(Number(splitter.getAttribute('aria-valuenow'))));
window.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || e.isComposing || e.defaultPrevented) return;
  if (e.key === 'Escape' && workspace.classList.contains('full')) return maximize(null);
  if (!e.ctrlKey && !e.metaKey) return;
  const key = e.key.toLowerCase();
  if (key === 'o') $('btn-open').click();
  else if (key === 's') $('download-input').click();
  else if (key === 'f' && e.shiftKey) formatInput(false);
  else if (key === 'k' && result?.hasData) {
    if ($('source').classList.contains('active')) maximize(null);
    changeView('tree');
    $('search').focus();
    $('search').select();
  } else return;
  e.preventDefault();
});
window.addEventListener('beforeunload', e => {
  if (dirty) { e.preventDefault(); e.returnValue = true; }
});

async function init() {
  const hash = location.hash;
  if (!hash.startsWith('#data=')) return load({ ...SAMPLES.yaml, sample: true }, false);
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const shared = await openShare(hash);
    if (!Object.hasOwn(FORMAT_LABEL, shared.format)) throw new Error();
    load({ text: shared.text, type: shared.format }, false);
    toast('已打开分享内容');
  } catch {
    load({ text: '' }, false);
    toast('分享内容无法打开，请检查链接是否完整');
  }
}
init();
