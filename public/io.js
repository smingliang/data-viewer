// 仅显式导入 URL 时请求远端。限制解压后的字节数，包含分享链接。
export const MAX_BYTES = 5 * 1024 * 1024;
const tooLarge = '内容超过 5 MiB，请拆分文件后打开';
const SHARE_LIMIT = 24000;

async function readBytes(stream, max = MAX_BYTES) {
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return new Blob(parts);
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw new Error(tooLarge);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function readFile(blob) {
  if (blob.size > MAX_BYTES) throw new Error(tooLarge);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer()); }
  catch { throw new Error('无法解码，请使用 UTF-8 编码的文本文件'); }
  if (text.includes('\0')) throw new Error('文件包含二进制数据，请选择文本文件');
  return text;
}

export async function loadURL(address, proxy, signal) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('请输入不含登录信息的 HTTPS 地址');
  url.hash = '';
  if (url.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/blob\//.test(url.pathname)) {
    url.hostname = 'raw.githubusercontent.com';
    url.pathname = url.pathname.replace('/blob/', '/');
  } else if (url.hostname === 'gist.github.com' && /^\/[^/]+\/[a-f\d]+\/?$/i.test(url.pathname)) {
    url.hostname = 'gist.githubusercontent.com';
    url.pathname = url.pathname.replace(/\/$/, '') + '/raw';
  }
  const target = proxy ? '/api/fetch?url=' + encodeURIComponent(url.href) : url.href;
  const response = await fetch(target, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal });
  if (!response.ok) {
    const detail = proxy && await response.json().catch(() => null);
    throw new Error(detail?.error || '文件请求失败，HTTP ' + response.status);
  }
  if (Number(response.headers.get('Content-Length')) > MAX_BYTES) {
    await response.body?.cancel();
    throw new Error(tooLarge);
  }
  const content = response.body ? await readBytes(response.body) : new Blob();
  const name = url.pathname.split('/').pop() || '远程文件';
  const text = await readFile(content);
  // 路径中的转义错误不应阻止正常读取文本。
  let decoded = name;
  try { decoded = decodeURIComponent(name); } catch { /* 保留原文件名 */ }
  return { name: decoded, text };
}

export function download(text, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  if (!/\.(?:jsonc?|jsonl|ndjson|geojson|ya?ml|toml|xml|csv|tsv|md|markdown|log|txt)$/i.test(name)) name += '.txt';
  link.download = name.replace(/[\\/:*?"<>|]/g, '_');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function shareLink(format, text) {
  if (!window.CompressionStream) throw new Error('当前浏览器不支持压缩分享链接');
  const input = new Blob([text]);
  if (input.size > MAX_BYTES) throw new Error(tooLarge);
  const blob = await readBytes(input.stream().pipeThrough(new CompressionStream('gzip')));
  if (blob.size * 4 / 3 > SHARE_LIMIT) throw new Error('分享链接过长，请下载文件后分享');
  const encoded = btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return location.origin + location.pathname + '#data=' + format + '.' + encoded;
}

export async function openShare(hash) {
  const [, format, data] = hash.match(/^#data=([a-z]+)\.([A-Za-z0-9_-]+)$/) || [];
  if (!data || data.length > SHARE_LIMIT) throw new Error('分享链接无效');
  const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return { format, text: await readFile(await readBytes(stream)) };
}
