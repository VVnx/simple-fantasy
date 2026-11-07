import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
export async function readCredential() {
  const input = await new Promise((resolve, reject) => {
    let value = '';
    const terminal = process.stdin.isTTY;
    const finish = (error) => {
      process.stdin.removeListener('data', onData);
      process.stdin.removeListener('end', onEnd);
      if (terminal) process.stdin.setRawMode(false);
      process.stdin.pause();
      error ? reject(error) : resolve(value);
    };
    const onData = (chunk) => {
      value += chunk;
      if (value.includes('\u0003')) finish(new Error('发布已取消。'));
      else if (value.length > 8192) finish(new Error('凭证输入过长。'));
      else if (/[\r\n]/.test(value)) finish();
    };
    const onEnd = () => finish();
    if (terminal) process.stdin.setRawMode(true);
    process.stderr.write('Ready for credential JSON on stdin (input is hidden).\n');
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', onData);
    process.stdin.once('end', onEnd);
    process.stdin.resume();
  });
  let value;
  try { value = JSON.parse(input); } catch { throw new Error('请通过标准输入提供凭证 JSON。'); }
  if (typeof value.token !== 'string' || !value.token || /\s/.test(value.token) || value.token.length > 4096) {
    throw new Error('发布凭证无效。');
  }
  return value.token;
}

export function siteOrigin(value) {
  const site = new URL(value);
  if (site.protocol !== 'https:' || site.username || site.password || site.pathname !== '/' || site.search || site.hash) throw new Error('--site 必须是 Sites 返回的 HTTPS 网站根地址。');
  return site;
}
export const revision = briefing => createHash('sha256').update(briefing.title + '\0' + briefing.content).digest('hex');
export async function readPublished(site, date) {
  const endpoint = new URL('/api/briefings',site); endpoint.searchParams.set('date',date);
  const result = await fetch(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
  if (!result.ok) throw new Error(`回读失败（HTTP ${result.status}）。`);
  return (await result.json()).briefing;
}
export async function uploadAsset(site, date, kind, file, token, briefing) {
  const bytes = await readFile(file);
  if (!bytes.length || bytes.length >= 15_000_000) throw new Error('文件必须小于 15 MB。');
  const endpoint = new URL('/api/briefing-assets',site);
  endpoint.searchParams.set('date',date); endpoint.searchParams.set('kind',kind);
  const response = await fetch(endpoint,{method:'PUT',redirect:'error',signal:AbortSignal.timeout(90000),
    headers:{Authorization:`Bearer ${token}`,'Content-Type':kind === 'word' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'image/png',
      ...(kind === 'word' ? {'If-Match':revision(briefing)} : {})},body:bytes});
  if (!response.ok) throw new Error(`文件上传失败（HTTP ${response.status}），请先回读再重试。`);
  const check = await fetch(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(90000)});
  if (!check.ok) throw new Error(`文件已提交，但下载回读失败（HTTP ${check.status}）。`);
  const hash = createHash('sha256').update(new Uint8Array(await check.arrayBuffer())).digest('hex');
  if (hash !== createHash('sha256').update(bytes).digest('hex')) throw new Error('文件已提交，但下载哈希与原文件不符。');
  if (kind === 'word' && revision(await readPublished(site,date)) !== revision(briefing)) throw new Error('正文已变化，上传文件只对应此前版本，请重新确认。');
  return {kind,bytes:bytes.length,sha256:hash,verified:true};
}
