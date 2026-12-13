import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  keymap, placeholder, Decoration, ViewPlugin } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting, bracketMatching, indentUnit, StreamLanguage,
  foldGutter, foldKeymap, syntaxTree } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, search } from '@codemirror/search';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { xml } from '@codemirror/lang-xml';
import { markdown } from '@codemirror/lang-markdown';
import { toml } from '@codemirror/legacy-modes/mode/toml';

const syntax = HighlightStyle.define([
  { tag: [t.propertyName, t.attributeName, t.tagName, t.heading], color: 'var(--key)' },
  { tag: [t.string, t.content, t.attributeValue, t.url], color: 'var(--str)' },
  { tag: [t.number], color: 'var(--num)' },
  { tag: [t.keyword, t.atom, t.bool, t.null, t.labelName], color: 'var(--bool)' },
  { tag: [t.punctuation, t.separator, t.bracket], color: 'var(--punc)' },
  { tag: t.comment, color: 'var(--comment)', fontStyle: 'italic' },
  { tag: t.strong, fontWeight: 'bold' },
]);

// Lezer 的 YAML 语法将未加引号的标量统一标为 Literal。仅对可见行区分数字和布尔值。
function scalarMarks(view) {
  const ranges = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({ from, to, enter(node) {
      if (node.name !== 'Literal' || node.node.parent?.name === 'Key' || node.to - node.from > 80) return;
      const value = view.state.sliceDoc(node.from, node.to);
      const kind = /^(true|false|null|~)$/i.test(value) ? 'bool'
        : /^[-+]?(?:\d+(?:\.\d+)?(?:e[+-]?\d+)?|0x[\da-f]+)$/i.test(value) ? 'num' : null;
      if (kind) ranges.push(Decoration.mark({ class: 'scalar-' + kind }).range(node.from, node.to));
    }});
  }
  return Decoration.set(ranges, true);
}
const scalars = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = scalarMarks(view); }
  update(u) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state))
      this.decorations = scalarMarks(u.view);
  }
}, { decorations: v => v.decorations });
const languages = {
  json: json(), jsonl: json(), xml: xml(), yaml: [yaml(), scalars],
  toml: StreamLanguage.define(toml), markdown: markdown(),
};

export function createEditor(parent, onEdit, onCursor, isSample) {
  const language = new Compartment(), indent = new Compartment(), wrap = new Compartment();
  const error = new Compartment();
  let currentFormat = '';
  const extensions = [
    EditorView.contentAttributes.of({ 'aria-label': '源数据编辑器', spellcheck: 'false', autocapitalize: 'off' }),
    placeholder('在此粘贴内容，或拖入文件…'),
    lineNumbers(), foldGutter({ openText: '⌄', closedText: '›' }), highlightActiveLineGutter(),
    highlightActiveLine(), bracketMatching(), history(), search({ top: true }),
    syntaxHighlighting(syntax), EditorState.tabSize.of(2), indent.of(indentUnit.of('  ')),
    language.of([]), wrap.of([]), error.of([]),
    EditorState.phrases.of({
      'Find': '查找', 'Replace': '替换', 'next': '下一个', 'previous': '上一个',
      'all': '全部', 'match case': '区分大小写', 'by word': '全词', 'regexp': '正则',
      'replace': '替换', 'replace all': '替换全部', 'close': '关闭', 'Go to line': '跳转到行',
    }),
    keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
    // 在未改动的示例中直接粘贴，即可替换整份示例。局部选择仍按正常粘贴处理。
    EditorState.transactionFilter.of(tr => {
      if (!tr.isUserEvent('input.paste') || !isSample() || !tr.startState.selection.main.empty) return tr;
      let paste;
      tr.changes.iterChanges((a, b, c, d, inserted) => { paste = inserted; });
      if (!paste) return tr;
      return { changes: { from: 0, to: tr.startState.doc.length, insert: paste },
        selection: { anchor: 0 }, userEvent: 'input.paste' };
    }),
    EditorView.updateListener.of(u => {
      if (u.docChanged) {
        let replaced = false;
        u.changes.iterChangedRanges((a, b) => { if (a === 0 && b === u.startState.doc.length) replaced = true; });
        onEdit(u.state.doc.toString(), replaced && u.transactions.some(t => t.isUserEvent('input')));
      }
      if (u.docChanged || u.selectionSet) {
        const head = u.state.selection.main.head;
        const line = u.state.doc.lineAt(head);
        onCursor(line.number, head - line.from + 1);
      }
    }),
  ];
  const view = new EditorView({ parent, extensions });
  const configure = (compartment, value) => view.dispatch({ effects: compartment.reconfigure(value) });
  return {
    // 文档切换时重置撤销历史，防止把上一个文件的内容撤销到新文件名下。
    open(text) {
      const settings = [indent, wrap].map(c => c.reconfigure(c.get(view.state)));
      currentFormat = '';
      view.setState(EditorState.create({ doc: text, extensions }));
      view.dispatch({ effects: settings });
      onCursor(1, 1);
      view.scrollDOM.scrollTo(0, 0);
    },
    get lines() { return view.state.doc.lines; },
    setValue(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 },
        effects: [EditorView.scrollIntoView(0, { y: 'start', yMargin: 15, x: 'start' }), error.reconfigure([])] });
    },
    language(format) {
      if (format === currentFormat) return;
      currentFormat = format;
      configure(language, languages[format] || []);
    },
    setIndent(size) { configure(indent, indentUnit.of(' '.repeat(size))); },
    wrap(active) { configure(wrap, active ? EditorView.lineWrapping : []); },
    markError(number) {
      const doc = view.state.doc;
      const marks = number ? [Decoration.line({ class: 'line-error' }).range(doc.line(Math.min(number, doc.lines)).from)] : [];
      configure(error, EditorView.decorations.of(Decoration.set(marks)));
    },
    jump(number = 1, column = 1) {
      const line = view.state.doc.line(Math.min(number, view.state.doc.lines));
      view.dispatch({ selection: { anchor: Math.min(line.to, line.from + Math.max(0, column - 1)) }, scrollIntoView: true });
      view.focus();
    },
    refresh() { view.requestMeasure(); },
    focus() { view.focus(); },
  };
}
