import { cellText, serialize } from './parsers.js';

const ROW = 30;
const PAD = 10;
const BUFFER = 10;
let instance = 0;

const paths = {
  arrow: 'M9 6l6 6-6 6',
  object: 'M9 3H7a2 2 0 0 0-2 2v4q0 3-3 3 3 0 3 3v4a2 2 0 0 0 2 2h2 M15 3h2a2 2 0 0 1 2 2v4q0 3 3 3-3 0-3 3v4a2 2 0 0 1-2 2h-2',
  array: 'M9 3H5v18h4 M15 3h4v18h-4',
  string: 'M4 8V5h16v3 M12 5v15 M9 20h6',
  number: 'M4 9h17 M3 15h17 M10 3 6 21 M18 3l-4 18',
  boolean: 'M8 5h8a7 7 0 1 1 0 14H8A7 7 0 1 1 8 5 M16 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6',
  null: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M5.6 18.4 18.4 5.6',
  copy: 'M11 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2 M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="dt-${name}"><path d="${paths[name]}"/></svg>`;
}

function typeOf(value) {
  if (value == null) return 'null';
  if (value instanceof Date) return 'string';
  if (Array.isArray(value)) return 'array';
  return typeof value === 'bigint' ? 'number' : typeof value;
}

// 深度优先索引。end 指向整个子树之后，收起时可直接跳过其所有后代。
function indexTree(data) {
  const nodes = [];
  const stack = [];
  function add(value, key, parent, pos) {
    const type = typeOf(value);
    const keys = type === 'object' ? Object.keys(value) : null;
    const count = type === 'array' ? value.length : keys?.length ?? 0;
    const depth = parent ? parent.depth + 1 : 0;
    const id = nodes.length;
    const node = { id, end: id + 1, row: -1, depth, parent, pos, key, value, type, count, open: depth < 2 };
    nodes.push(node);
    if (count) stack.push({ node, keys, cursor: 0 });
  }
  add(data, 'root', null, 0);
  while (stack.length) {
    const frame = stack.at(-1);
    const { node, keys } = frame;
    if (frame.cursor === node.count) {
      node.end = nodes.length;
      stack.pop();
    } else {
      const pos = frame.cursor++;
      const key = keys ? keys[pos] : pos;
      add(node.value[key], key, node, pos);
    }
  }
  return nodes;
}

function pathFor(node) {
  const parts = [];
  for (let n = node; n.parent; n = n.parent) {
    if (typeof n.key === 'number') parts.push(`[${n.key}]`);
    else if (/^[A-Za-z_$][\w$]*$/.test(n.key)) parts.push('.' + n.key);
    else parts.push(`[${JSON.stringify(n.key)}]`);
  }
  return '$' + parts.reverse().join('');
}

function keyOf(node) {
  if (typeof node.key === 'number') return String(node.key);
  if (/[\u0000-\u001f]/.test(node.key)) return JSON.stringify(node.key);
  return node.key || '""';
}

function isGroup(node) {
  return node.type === 'object' || node.type === 'array';
}

function copyText(node) {
  if (!isGroup(node)) return cellText(node.value);
  // YAML 和 TOML 的无穷值及 NaN 无法直接序列化为 JSON。
  try { return serialize(node.value, 'json'); }
  catch { return cellText(node.value); }
}

// 只渲染长文本的命中片段；复制、路径、搜索始终使用完整数据。
function label(className, text, query) {
  const el = document.createElement('span');
  el.className = className;
  if (text.length > 8000) {
    const center = query ? text.toLowerCase().indexOf(query) : 0;
    const start = Math.max(0, center - 42);
    const end = start + 8000;
    text = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }
  if (!query) {
    el.textContent = text;
    return el;
  }
  const lower = text.toLowerCase();
  let offset = 0;
  for (let i = 0; i < 64; i++) {
    const start = lower.indexOf(query, offset);
    if (start < 0) break;
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, start + query.length);
    el.append(text.slice(offset, start), mark);
    offset = start + query.length;
  }
  el.append(text.slice(offset));
  return el;
}

export function createTree(container, { onSelect, onSearch, onCopy }) {
  const prefix = 'dt-' + (++instance) + '-';
  container.classList.add('dt-tree');
  container.setAttribute('role', 'tree');
  if (!container.hasAttribute('aria-label')) container.setAttribute('aria-label', '数据树');
  container.tabIndex = 0;
  const spacer = document.createElement('div');
  const pane = document.createElement('div');
  spacer.className = 'dt-spacer';
  pane.className = 'dt-window';
  spacer.setAttribute('role', 'presentation');
  pane.setAttribute('role', 'presentation');
  spacer.append(pane);
  container.replaceChildren(spacer);
  container.style.setProperty('--dt-row', ROW + 'px');

  let nodes = [], visible = [], matches = [];
  let query = '', current = -1, selected = null;
  let first = -1, last = -1;

  function makeRow(node) {
    const row = document.createElement('div');
    row.className = 'dt-row';
    row.id = prefix + node.id;
    row.dataset.id = node.id;
    row.setAttribute('role', 'treeitem');
    row.setAttribute('aria-level', node.depth + 1);
    row.setAttribute('aria-posinset', node.pos + 1);
    row.setAttribute('aria-setsize', node.parent?.count ?? 1);
    row.setAttribute('aria-selected', node === selected);
    row.style.setProperty('--dt-depth', node.depth);
    if (node.count) row.setAttribute('aria-expanded', node.open);
    if (matches[current] === node) row.classList.add('dt-match');
    // SVG 路径只来自上面的静态表；用户提供的文本均通过 textContent / append 写入。
    row.innerHTML = (node.count ? icon('arrow') : '<span class="dt-arrow"></span>') + icon(node.type);
    row.append(label('dt-key', keyOf(node), query));
    if (isGroup(node)) {
      const size = node.type === 'array' ? `[${node.count}]` : `{${node.count}}`;
      row.append(label('dt-count', size));
    } else {
      const value = cellText(node.value);
      const text = node.type === 'string' ? JSON.stringify(value) : value;
      row.append(label('dt-colon', ': '), label('dt-value dt-' + node.type, text, query));
    }
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.tabIndex = -1;
    copy.className = 'dt-copy-btn';
    copy.title = '复制值';
    copy.setAttribute('aria-label', '复制值');
    copy.innerHTML = icon('copy');
    row.append(copy);
    return row;
  }

  // 固定行高的虚拟窗口。滚动时保留缓冲区，真实 DOM 数量仅随窗口高度变化。
  function paint(force = false) {
    const top = container.scrollTop - PAD;
    const start = Math.max(0, Math.floor(top / ROW));
    const end = Math.min(visible.length, Math.ceil((top + container.clientHeight) / ROW));
    if (!force && start >= first && end <= last) return;
    first = Math.max(0, start - BUFFER);
    last = Math.min(visible.length, end + BUFFER);
    pane.style.top = PAD + first * ROW + 'px';
    pane.replaceChildren(...visible.slice(first, last).map(makeRow));
    const active = selected ?? nodes[0];
    if (active && active.row >= first && active.row < last) {
      container.setAttribute('aria-activedescendant', prefix + active.id);
    } else {
      container.removeAttribute('aria-activedescendant');
    }
  }

  function flatten() {
    visible = [];
    for (let i = 0; i < nodes.length;) {
      const n = nodes[i];
      n.row = visible.length;
      visible.push(n);
      i = n.open ? i + 1 : n.end;
    }
    spacer.style.height = visible.length ? visible.length * ROW + PAD * 2 + 'px' : '0';
  }

  function select(node, align = true) {
    selected = node;
    if (align) {
      const top = PAD + node.row * ROW;
      const y = container.scrollTop;
      const height = container.clientHeight;
      if (top < y || top + ROW > y + height) {
        container.scrollTop = Math.max(0, top - (height - ROW) / 2);
      }
    }
    paint(true);
    onSelect(pathFor(node), node.value);
  }

  function toggle(node) {
    if (node.count) {
      node.open = !node.open;
      flatten();
    }
    select(node, false);
  }

  function expand(open) {
    for (const n of nodes) n.open = open;
    flatten();
    if (nodes.length) select(open && selected ? selected : nodes[0]);
  }

  function step(delta) {
    if (!matches.length) return;
    current = (current + delta + matches.length) % matches.length;
    const node = matches[current];
    let changed = false;
    for (let n = node.parent; n; n = n.parent) {
      if (!n.open) {
        n.open = true;
        changed = true;
      }
    }
    if (changed) flatten();
    container.scrollLeft = 0;
    select(node);
    pane.querySelector('.dt-match mark')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    onSearch(current + 1, matches.length);
  }

  function search(text) {
    query = text.toLowerCase();
    current = -1;
    matches = query ? nodes.filter(n =>
      (n.parent && keyOf(n).toLowerCase().includes(query)) ||
      (!isGroup(n) && cellText(n.value).toLowerCase().includes(query))
    ) : [];
    if (matches.length) return step(1);
    paint(true);
    onSearch(0, 0);
  }

  function setData(data) {
    nodes = indexTree(data);
    selected = null;
    container.scrollTo(0, 0);
    flatten();
    onSelect('$', data);
    search(query);
  }

  function reset() {
    nodes = [];
    selected = null;
    flatten();
    search('');
  }

  container.addEventListener('scroll', () => paint(), { passive: true });
  new ResizeObserver(() => paint()).observe(container);
  container.addEventListener('click', event => {
    const row = event.target.closest('.dt-row');
    if (!row) return;
    const node = nodes[row.dataset.id];
    container.focus({ preventScroll: true });
    if (event.target.closest('.dt-copy-btn')) return onCopy(copyText(node));
    if (!window.getSelection()?.isCollapsed) return;
    toggle(node);
  });

  container.addEventListener('keydown', event => {
    if (!nodes.length || event.altKey) return;
    const node = selected ?? nodes[0];
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === 'c' && window.getSelection()?.isCollapsed) {
        event.preventDefault();
        onCopy(copyText(node));
      }
      return;
    }
    const page = Math.max(1, Math.floor(container.clientHeight / ROW) - 1);
    let index = node.row;
    switch (event.key) {
      case 'Home': index = 0; break;
      case 'End': index = visible.length - 1; break;
      case 'ArrowUp': index--; break;
      case 'ArrowDown': index++; break;
      case 'PageUp': index -= page; break;
      case 'PageDown': index += page; break;
      case 'ArrowRight':
        if (node.count && !node.open) index = null;
        else if (node.count) index++;
        break;
      case 'ArrowLeft':
        if (node.count && node.open) index = null;
        else if (node.parent) index = node.parent.row;
        break;
      case ' ':
      case 'Enter': index = null; break;
      default: return;
    }
    event.preventDefault();
    if (index === null) toggle(node);
    else select(visible[Math.max(0, Math.min(index, visible.length - 1))]);
  });

  return { setData, search, step, expandAll: () => expand(true), collapseAll: () => expand(false), reset };
}
