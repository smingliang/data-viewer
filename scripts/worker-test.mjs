// 只使用本地模拟响应，不依赖 Cloudflare 账户或外部网络。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/worker.js';

const env = { ALLOWED_HOSTS: 'raw.githubusercontent.com, gist.githubusercontent.com' };
const origin = 'https://viewer.example.com';
const target = 'https://raw.githubusercontent.com/test/project/main/config.yaml';

function call(path, options, bindings = env) {
  return worker.fetch(new Request(origin + path, options), bindings);
}

function proxy(raw = target, bindings = env, options) {
  return call('/api/fetch?url=' + encodeURIComponent(raw), options, bindings);
}

test('健康检查、未知接口和静态资源', async () => {
  const health = await call('/api/health');
  assert.equal((await health.json()).ok, true);
  assert.equal((await call('/api/missing')).status, 404);
  assert.equal((await call('/api/fetch')).status, 400);
  assert.equal((await proxy(target, env, { method: 'POST' })).status, 405);
  const asset = await call('/index.html', {}, { ASSETS: { fetch: req => new Response(req.url) } });
  assert.equal(await asset.text(), origin + '/index.html');
});

test('仅允许精确匹配的 HTTPS 地址，空白名单关闭代理', async t => {
  const fake = t.mock.method(globalThis, 'fetch', () => new Response('test'));
  for (const raw of ['bad URL', target.replace('https:', 'http:'),
    'https://user:pass@raw.githubusercontent.com/', 'https://raw.githubusercontent.com:8080/']) {
    assert.equal((await proxy(raw)).status, 400);
  }
  for (const raw of ['https://foo.raw.githubusercontent.com/', 'https://raw.githubusercontent.com.example.org/']) {
    assert.equal((await proxy(raw)).status, 403);
  }
  assert.equal((await proxy(origin, { ALLOWED_HOSTS: 'viewer.example.com' })).status, 403);
  assert.equal((await proxy(target, { ALLOWED_HOSTS: '  , ' })).status, 403);
  assert.equal((await proxy(target, {})).status, 403);
  assert.equal(fake.mock.callCount(), 0);
});

test('重定向逐跳校验并限制次数', async t => {
  const fake = t.mock.method(globalThis, 'fetch', () => Response.redirect('https://example.org/'));
  assert.equal((await proxy()).status, 403);
  assert.equal(fake.mock.callCount(), 1);
  fake.mock.mockImplementation(() => new Response(null, { status: 307, headers: { Location: '/next' } }));
  assert.equal((await proxy()).status, 502);
  assert.equal(fake.mock.callCount(), 5);
});

test('允许相对跳转，强制按纯文本返回，不转发登录信息、不缓存', async t => {
  const html = '<h1>示例</h1>';
  const fake = t.mock.method(globalThis, 'fetch', () => new Response(html, {
    headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'other=1' },
  }));
  fake.mock.mockImplementationOnce(() => new Response(null, { status: 302, headers: { Location: '/next' } }));
  const res = await proxy(target, env, { headers: { Authorization: 'demo', Cookie: 'test=1' } });
  assert.equal(fake.mock.callCount(), 2);
  assert.equal(fake.mock.calls[1].arguments[0], 'https://raw.githubusercontent.com/next');
  for (const { arguments: [, init] } of fake.mock.calls) {
    assert.equal(init.redirect, 'manual');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).has('cookie'), false);
    assert.equal(new Headers(init.headers).has('authorization'), false);
  }
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.has('set-cookie'), false);
  assert.equal(res.headers.has('access-control-allow-origin'), false);
  assert.equal(await res.text(), html);
});

test('按响应头和实际读取字节数限制体积，支持空文件', async t => {
  const limits = { ...env, MAX_FETCH_BYTES: '3' };
  const fake = t.mock.method(globalThis, 'fetch', () => new Response('好'));
  assert.equal(await (await proxy(target, limits)).text(), '好');
  fake.mock.mockImplementationOnce(() => new Response('A', { headers: { 'Content-Length': '4' } }));
  assert.equal((await proxy(target, limits)).status, 413);
  fake.mock.mockImplementationOnce(() => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(3));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  })));
  assert.equal((await proxy(target, limits)).status, 413);
  fake.mock.mockImplementationOnce(() => new Response(null, { status: 204 }));
  assert.equal(await (await proxy()).text(), '');
});

test('上游报错不泄露内部异常', async t => {
  const fake = t.mock.method(globalThis, 'fetch', () => new Response(null, { status: 404 }));
  assert.equal((await proxy()).status, 502);
  fake.mock.mockImplementation(() => { throw new Error('internal details'); });
  const res = await proxy();
  assert.equal(res.status, 502);
  assert.doesNotMatch((await res.json()).error, /internal details/);
});
