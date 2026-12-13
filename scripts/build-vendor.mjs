// 生成浏览器使用的本地 ESM 资源。升级依赖或修改 src/editor.js、src/ui.js 后运行 npm run build。
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const entry = `
import * as yaml from 'js-yaml';
import * as toml from 'smol-toml';
export { yaml, toml };
export { XMLParser, XMLBuilder, XMLValidator } from 'fast-xml-parser';
export { default as Papa } from 'papaparse';
export { marked } from 'marked';
export { default as DOMPurify } from 'dompurify';
`;

const parsers = await build({
  metafile: true,
  stdin: { contents: entry, resolveDir: root, loader: 'js' },
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  outfile: path.join(root, 'public/vendor/libs.js'),
  legalComments: 'eof',
  logLevel: 'info',
});

const ui = await build({
  metafile: true,
  entryPoints: [path.join(root, 'src/ui.js')],
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2022'],
  outfile: path.join(root, 'public/vendor/ui.js'),
  legalComments: 'eof',
  logLevel: 'info',
});

// 保留实际打入浏览器包的依赖许可。
const packages = new Set();
for (const { metafile } of [parsers, ui]) {
  for (const output of Object.values(metafile.outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
      const dir = file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
      if (dir && bytesInOutput) packages.add(dir);
    }
  }
}
const notices = [];
for (const dir of [...packages].sort()) {
  const { name, version, author, license, repository } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  const file = (await readdir(dir)).find(f => /^licen[cs]e(?:\..*)?$/i.test(f));
  const notice = file ? (await readFile(path.join(dir, file), 'utf8')).trim()
    : [license, author, repository?.url].filter(Boolean).join('\n');
  notices.push(name + ' ' + version + '\n\n' + notice);
}
await writeFile(path.join(root, 'public/vendor/NOTICE.txt'), notices.join('\n\n' + '-'.repeat(70) + '\n\n') + '\n');
