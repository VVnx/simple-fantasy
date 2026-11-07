import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { readCredential, readPublished, siteOrigin, uploadAsset } from './briefing-client.mjs';
try {
  const {values} = parseArgs({options:{site:{type:'string'},date:{type:'string'},file:{type:'string'},title:{type:'string'},word:{type:'string'},cover:{type:'string'}}});
  if (!values.site || !values.date || (!values.file && !values.word && !values.cover)) throw new Error('需要 --site、--date 和 --file / --word / --cover。');
  const site = siteOrigin(values.site);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) throw new Error('日期格式应为 YYYY-MM-DD。');
  const bytes = values.file ? await readFile(values.file) : null;
  if (bytes && bytes.length > 64 * 1024) throw new Error('简报不能超过 64 KB。');
  const content = bytes ? new TextDecoder('utf-8',{fatal:true}).decode(bytes) : null;
  if (content !== null && !content.trim()) throw new Error('正文不能为空。');
  const token = await readCredential();
  if (content !== null) {
    const endpoint = new URL('/api/briefings',site); endpoint.searchParams.set('date',values.date);
    if (values.title !== undefined) endpoint.searchParams.set('title',values.title);
    const result = await fetch(endpoint,{method:'PUT',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'text/plain; charset=utf-8'},body:content});
    if (!result.ok) throw new Error(`发布失败（HTTP ${result.status}），请先回读再重试。`);
  }
  const briefing = await readPublished(site,values.date);
  if (!briefing || (content !== null && briefing.content !== content) || (values.title !== undefined && briefing.title !== values.title)) throw new Error('线上正文或标题与待上传版本不一致，请先确认。');
  const assets = [];
  for (const kind of ['word','cover']) if (values[kind]) assets.push(await uploadAsset(site,values.date,kind,values[kind],token,briefing));
  const page = new URL('/briefings',site); page.searchParams.set('date',values.date);
  console.log(JSON.stringify({date:values.date,url:page.href,assets,verified:true}));
} catch (error) {
  console.error(error instanceof TypeError ? '发布请求失败，请检查网络和 UTF-8 文件。' : error.message);
  process.exitCode = 1;
}
