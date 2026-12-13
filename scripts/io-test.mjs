import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BYTES, readFile, loadURL, openShare, shareLink } from '../public/io.js';

test('本地文件只接受大小合规的 UTF-8 文本', async () => {
  assert.equal(await readFile(new Blob(['配置: true'])), '配置: true');
  await assert.rejects(readFile(new Blob([Uint8Array.of(255)])), /UTF-8/);
  await assert.rejects(readFile(new Blob(['\0'])), /二进制/);
  await assert.rejects(readFile(new Blob([new Uint8Array(MAX_BYTES + 1)])), /5 MiB/);
});

test('URL 导入默认直连且不携带 Cookie，仅显式开启代理时发送给本站', async t => {
  const mock = t.mock.method(globalThis, 'fetch', () => new Response('host: demo'));
  const url = 'https://github.com/example/project/blob/main/config.yaml#L42';
  assert.deepEqual(await loadURL(url, false), { name: 'config.yaml', text: 'host: demo' });
  const [direct, options] = mock.mock.calls[0].arguments;
  assert.equal(direct, 'https://raw.githubusercontent.com/example/project/main/config.yaml');
  assert.equal(options.credentials, 'omit');
  await loadURL(url, true);
  assert.equal(mock.mock.calls[1].arguments[0], '/api/fetch?url=' + encodeURIComponent(direct));
  await assert.rejects(loadURL('http://example.com/file.yml'), /HTTPS/);
  await assert.rejects(loadURL('https://user@example.com/file.yml'), /登录信息/);
  assert.equal(mock.mock.callCount(), 2);
});

test('分享链接只在片段中包含数据，支持 Unicode，并限制解压大小', async () => {
  globalThis.window = globalThis;
  globalThis.location = new URL('https://viewer.example.com/');
  try {
    const text = 'name: 测试\nport: 8080\n';
    const link = new URL(await shareLink('yaml', text));
    assert.equal(link.search, '');
    assert.deepEqual(await openShare(link.hash), { format: 'yaml', text });
    await assert.rejects(openShare('#data=json.no!'), /无效/);
    const gzip = new Blob([new Uint8Array(MAX_BYTES + 1)]).stream().pipeThrough(new CompressionStream('gzip'));
    const encoded = Buffer.from(await new Response(gzip).arrayBuffer()).toString('base64url');
    await assert.rejects(openShare('#data=json.' + encoded), /5 MiB/);
  } finally {
    delete globalThis.window;
    delete globalThis.location;
  }
});
