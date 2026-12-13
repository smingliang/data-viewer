import { highlight, cellText, toRows } from './parsers.js';
import { DOMPurify, marked } from './vendor/libs.js';

export function showCode(text, format) {
  const gutter = document.getElementById('code-gutter');
  const code = document.getElementById('code');
  const lines = text.split('\n').length;
  gutter.textContent = lines <= 50000 ? Array.from({ length: lines }, (_, i) => i + 1).join('\n') : '';
  if (text.length > 400000) code.textContent = text;
  else code.innerHTML = highlight(text, format);
  document.getElementById('code-info').textContent = lines.toLocaleString() + ' 行';
}

export function showPreview(container, text, format) {
  container.classList.toggle('plain', format !== 'markdown');
  if (format !== 'markdown') {
    container.textContent = text;
    return;
  }
  // 不允许远程媒体、任意样式、表单或嵌入文档。仅保留常用的 Markdown 标记。
  const fragment = DOMPurify.sanitize(marked.parse(text), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['p','a','blockquote','br','hr','pre','code','strong','em','s','del','sub','sup',
      'ul','ol','li','h1','h2','h3','h4','h5','h6','table','thead','tbody','tr','th','td','input'],
    ALLOWED_ATTR: ['href','title','type','checked','disabled','start','align'],
    ALLOW_DATA_ATTR: false,
  });
  for (const a of fragment.querySelectorAll('a')) {
    if (!/^https?:\/\//i.test(a.getAttribute('href') || '')) a.removeAttribute('href');
    else { a.target = '_blank'; a.rel = 'noreferrer noopener'; }
  }
  for (const box of fragment.querySelectorAll('input')) {
    if (box.type !== 'checkbox') box.remove();
    else box.disabled = true;
  }
  container.replaceChildren(fragment);
}

export function showTable(container, result) {
  const table = result.fields ? { cols: result.fields, rows: result.data } : toRows(result.data);
  if (!table?.cols.length) throw new Error('请切到树形或代码查看，或提供一组结构相似的记录。');
  const { cols, rows } = table;
  if (cols.length > 1000) throw new Error('列数超过 1,000，请先减少列数。');
  const pageSize = Math.min(100, Math.floor(4000 / cols.length));
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const prev = document.getElementById('page-prev'), next = document.getElementById('page-next');
  document.getElementById('table-info').textContent = rows.length.toLocaleString() + ' 行 × ' + cols.length + ' 列';
  const node = document.createElement('table');
  const titles = node.createTHead().insertRow();
  for (const name of cols) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name;
    titles.append(cell);
  }
  const body = node.createTBody();
  function draw(page) {
    prev.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    document.getElementById('page').textContent = (page + 1) + ' / ' + pages;
    prev.onclick = () => draw(page - 1);
    next.onclick = () => draw(page + 1);
    body.replaceChildren();
    for (const row of rows.slice(page * pageSize, (page + 1) * pageSize)) {
      const tr = body.insertRow();
      for (const col of cols) {
        tr.insertCell().textContent = Object.hasOwn(row, col) ? cellText(row[col]) : '';
      }
    }
    container.scrollTop = 0;
  }
  container.replaceChildren(node);
  draw(0);
}
