import { createElement, FolderOpen, Link2, BookOpen, Moon, Sun, CircleHelp, ChevronDown,
  CodeXml, WandSparkles, Trash2, Copy, Download, Expand, Minimize,
  Table2, Braces, Search, ChevronUp, ArrowDown, ArrowUp, FileCode2, CircleCheck, CircleAlert,
  ShieldCheck, Eye, FileText, ListTree, WrapText, ChevronsDownUp, ChevronsUpDown,
  Share2, ArrowRightLeft, CloudUpload, PanelLeft } from 'lucide';
const icons = { FolderOpen, Link2, BookOpen, Moon, Sun, CircleHelp, ChevronDown, CodeXml, WandSparkles, Trash2, Copy, Download, Expand, Minimize, Table2, Braces,
  Search, ChevronUp, ArrowDown, ArrowUp, FileCode2, CircleCheck, CircleAlert, ShieldCheck,
  Eye, FileText, ListTree, WrapText, ChevronsDownUp, ChevronsUpDown, Share2, ArrowRightLeft, CloudUpload, PanelLeft };

export function icon(name, size = 17) {
  return createElement(icons[name], { width: size, height: size, 'stroke-width': 1.8, 'aria-hidden': 'true' });
}
export { createEditor } from './editor.js';
