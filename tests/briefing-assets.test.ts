import {beforeEach,afterEach,describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {DatabaseSync,type SQLInputValue} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {renderToStaticMarkup} from 'react-dom/server';
import {GET,HEAD,PUT} from '@/app/api/briefing-assets/route';
import {GET as legacyCover} from '@/app/briefing-covers/[filename]/route';
import BriefingsPage from '@/app/briefings/page';
import {runWithBriefingEnv,type BriefingEnv} from '@/lib/briefing-runtime';
import {saveBriefing,getBriefingView} from '@/lib/data/briefings';
import {assetKey,briefingRevision,MAX_ASSET_BYTES,WORD_TYPE} from '@/lib/data/briefing-assets';
const token='local-asset-test-key',date='2026-11-07';
let db:DatabaseSync,env:BriefingEnv;
const objects=new Map<string,{bytes:Uint8Array;customMetadata:Record<string,string>}>();
function statement(sql:string,args:SQLInputValue[]=[]):D1PreparedStatement {
  return {bind:(...values:SQLInputValue[])=>statement(sql,values),first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)})} as unknown as D1PreparedStatement;
}
const run=<T>(fn:()=>T)=>runWithBriefingEnv(env,fn);
const word=Buffer.concat([Buffer.from([80,75,3,4]),Buffer.from('[Content_Types].xml word/document.xml')]);
const png=new Uint8Array(24);png.set([137,80,78,71,13,10,26,10]);png.set(Buffer.from('IHDR'),12);new DataView(png.buffer).setUint32(16,1922);new DataView(png.buffer).setUint32(20,818);
function meta(key:string) {
  const o=objects.get(key);return o?{size:o.bytes.length,httpEtag:'"test-etag"',customMetadata:o.customMetadata}:null;
}
beforeEach(async()=>{
  objects.clear();db=new DatabaseSync(':memory:');
  for(const file of readdirSync(new URL('../drizzle',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(new URL(`../drizzle/${file}`,import.meta.url),'utf8'));
  env={BRIEFING_PUBLISH_TOKEN_SHA256:createHash('sha256').update(token).digest('hex'),DB:{prepare:statement,batch:(q:D1PreparedStatement[])=>Promise.all(q.map(x=>x.all()))} as unknown as D1Database,BUCKET:{
    head:async(key:string)=>meta(key),get:async(key:string)=>{const o=objects.get(key);return o?{...meta(key),body:new Response(o.bytes.slice().buffer as ArrayBuffer).body}:null;},
    put:async(key:string,bytes:Uint8Array,options:{customMetadata:Record<string,string>})=>{objects.set(key,{bytes:bytes.slice(),customMetadata:options.customMetadata});return meta(key);},
  } as unknown as R2Bucket};
  await run(()=>saveBriefing(date,'今日公开简报','球员表现与轮换建议。'));
});
afterEach(()=>db.close());
async function upload(kind='word',body:BodyInit=word,extra:Record<string,string>={}) {
  const briefing=(await run(()=>getBriefingView(date))).briefing!;
  return run(()=>PUT(new Request(`https://example.test/api/briefing-assets?date=${date}&kind=${kind}`,{method:'PUT',body,headers:{Authorization:`Bearer ${token}`,'Content-Type':kind==='word'?WORD_TYPE:'image/png','If-Match':briefingRevision(briefing),...extra}})));
}
const request=(kind='word',value=date)=>new Request(`https://example.test/api/briefing-assets?date=${value}&kind=${kind}`);
describe('durable briefing attachments',()=>{
  it('requires the existing publisher credential and an exact article revision',async()=>{
    expect((await upload('word',word,{Authorization:''})).status).toBe(401);
    expect((await upload('word',word,{'If-Match':'old-text'})).status).toBe(409);
    expect(objects.size).toBe(0);
    const noBucket={...env,BUCKET:undefined};
    expect((await runWithBriefingEnv(noBucket,()=>GET(request()))).status).toBe(503);
  });
  it('uploads, reads identical bytes, supports HEAD and exposes the download in the article',async()=>{
    expect((await run(()=>GET(request()))).status).toBe(404);
    const saved=await upload();expect(saved.status).toBe(200);
    const result=await run(()=>GET(request()));
    expect(result.headers.get('content-type')).toBe(WORD_TYPE);
    expect(result.headers.get('content-disposition')).toContain('.docx');
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await result.arrayBuffer())).toEqual(word);
    const head=await run(()=>HEAD(request()));expect(await head.text()).toBe('');expect(head.headers.get('content-length')).toBe(String(word.length));
    expect(head.headers.get('x-content-sha256')).toBe((await saved.json() as {sha256:string}).sha256);
    const page=await run(()=>BriefingsPage({searchParams:Promise.resolve({date})}));
    expect(renderToStaticMarkup(page)).toContain('下载 Word 版');
    expect((await upload()).status).toBe(200);expect(objects.size).toBe(1);
  });
  it('never serves the old Word after the text changes or for another date',async()=>{
    await upload();await run(()=>saveBriefing(date,'今日公开简报','修订后的正文。'));
    expect((await run(()=>GET(request()))).status).toBe(404);
    const page=await run(()=>BriefingsPage({searchParams:Promise.resolve({date})}));expect(renderToStaticMarkup(page)).not.toContain('下载 Word 版');
    expect((await run(()=>GET(request('word','2026-11-06')))).status).toBe(404);
    await upload();expect((await run(()=>GET(request()))).status).toBe(200);
    const current=(await run(()=>getBriefingView(date))).briefing!;expect(objects.has(assetKey(current,'word'))).toBe(true);
  });
  it('rejects invalid dates, kinds, media and oversized files without writing',async()=>{
    expect((await run(()=>GET(request('word','2026-02-30')))).status).toBe(400);
    expect((await run(()=>GET(request('private')))).status).toBe(400);
    expect((await upload('word','invalid zip')).status).toBe(400);
    expect((await upload('cover','invalid png')).status).toBe(400);
    expect((await upload('word',word,{'Content-Type':'text/html'})).status).toBe(415);
    expect((await upload('word',word,{'Content-Length':String(MAX_ASSET_BYTES+1)})).status).toBe(413);
    expect((await upload('word',new Uint8Array(MAX_ASSET_BYTES+1),{'Content-Length':'1'})).status).toBe(413);
    expect(objects.size).toBe(0);
  });
  it('stores cover dimensions and preserves legacy cover URLs without a source asset',async()=>{
    expect((await upload('cover',png)).status).toBe(200);
    const response=await run(()=>legacyCover(new Request(`https://example.test/briefing-covers/${date}.png`),{params:Promise.resolve({filename:`${date}.png`})}));
    expect(response.status).toBe(200);expect(response.headers.get('content-type')).toBe('image/png');expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    const page=await run(()=>BriefingsPage({searchParams:Promise.resolve({date})}));const html=renderToStaticMarkup(page);
    expect(html).toContain('下载封面');expect(html).toContain('width="1922"');expect(html).not.toContain(token);
  });
});
