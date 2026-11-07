// Import an explicitly reviewed local manifest; never glob private manuscripts.
import {readFile,writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {readCredential,readPublished,siteOrigin,uploadAsset} from './briefing-client.mjs';
try {
  const {values}=parseArgs({options:{site:{type:'string'},manifest:{type:'string'},receipt:{type:'string'}}});
  if (!values.site || !values.manifest || !values.receipt) throw new Error('需要 --site、--manifest、--receipt。');
  const site=siteOrigin(values.site),items=JSON.parse(await readFile(values.manifest,'utf8'));
  if (!Array.isArray(items) || items.some(x=>!/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.file || !x.title)) throw new Error('导入清单无效。');
  const token=await readCredential(),results=[];
  for (const item of items) {
    try {
      const content=await readFile(item.file,'utf8');
      if (!content.trim() || Buffer.byteLength(content)>64*1024) throw new Error('正文为空或超过64KB。');
      let briefing=await readPublished(site,item.date),status='existing';
      if (!briefing && item.existingOnly) throw new Error('线上没有该篇简报，未导入占位正文。');
      if (!briefing) {
        const endpoint=new URL('/api/briefings',site);endpoint.searchParams.set('date',item.date);endpoint.searchParams.set('title',item.title);
        const response=await fetch(endpoint,{method:'PUT',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'text/plain; charset=utf-8'},body:content});
        if (!response.ok) throw new Error(`正文上传失败（HTTP ${response.status}）。`);
        briefing=await readPublished(site,item.date);status='imported';
        if (!briefing || briefing.content!==content || briefing.title!==item.title) throw new Error('正文回读不一致。');
      }
      const assets=[];
      // Existing website edits win; only attach the matching local Word revision.
      if (item.word && briefing.content===content) assets.push(await uploadAsset(site,item.date,'word',item.word,token,briefing));
      if (item.cover) assets.push(await uploadAsset(site,item.date,'cover',item.cover,token,briefing));
      results.push({date:item.date,status:briefing.content===content?status:'preserved-different-online-text',assets,verified:true});
    } catch(error) {
      results.push({date:item.date,status:'failed',error:error instanceof TypeError?'请求失败，请先回读确认后再重试。':error.message});
      process.exitCode=1;
    }
    await writeFile(values.receipt,JSON.stringify(results,null,2)+'\n');
    console.log(JSON.stringify(results.at(-1)));
    if(process.exitCode)break;
  }
} catch(error) {console.error(error instanceof TypeError?'请求失败，请检查网络。':error.message);process.exitCode=1;}
