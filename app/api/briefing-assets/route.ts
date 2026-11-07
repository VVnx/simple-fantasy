import { createHash } from 'node:crypto';
import { authorizeBriefingPublish } from '@/lib/briefing-auth';
import { BriefingError, validateBriefingDate } from '@/lib/briefings';
import { getBriefingView } from '@/lib/data/briefings';
import { assetBucket, assetKey, briefingRevision, readAssetBytes, WORD_TYPE, type BriefingAssetKind } from '@/lib/data/briefing-assets';
import { API_ROBOTS_HEADERS } from '@/lib/seo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = {...API_ROBOTS_HEADERS, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'};
function failure(error: unknown) {
  const known = error instanceof BriefingError;
  if (!known) console.error('[briefing-assets] Storage operation failed');
  return Response.json({error:known ? error.message : '文件暂时无法读取或保存，请稍后重试。'}, {
    status:known ? error.status : 503,
    headers:{...headers, ...(known && error.status === 401 ? {'WWW-Authenticate':'Bearer'} : {})},
  });
}
async function selection(request: Request) {
  const params = new URL(request.url).searchParams;
  const date = validateBriefingDate(params.get('date') ?? '');
  const kind = params.get('kind');
  if (kind !== 'word' && kind !== 'cover') throw new BriefingError('文件类型无效。', 400);
  const {briefing} = await getBriefingView(date);
  if (!briefing) throw new BriefingError('暂无这篇简报。', 404);
  return {briefing, kind:kind as BriefingAssetKind};
}
async function download(request: Request, head: boolean) {
  try {
    const {briefing, kind} = await selection(request);
    const bucket = assetBucket(), key = assetKey(briefing,kind);
    const object = head ? await bucket.head(key) : await bucket.get(key);
    if (!object) throw new BriefingError('这篇简报暂未上传该文件。', 404);
    const type = kind === 'word' ? WORD_TYPE : 'image/png';
    const filename = `NBA-Fantasy-${briefing.date}.${kind === 'word' ? 'docx' : 'png'}`;
    return new Response(head ? null : (object as R2ObjectBody).body, {headers:{...headers,
      'Content-Type':type, 'Content-Length':String(object.size), ETag:object.httpEtag,
      'Content-Disposition':`${kind === 'word' ? 'attachment' : 'inline'}; filename="${filename}"`,
      ...(object.customMetadata?.sha256 ? {'X-Content-SHA256':object.customMetadata.sha256} : {}),
    }});
  } catch (error) { const response = failure(error); return head ? new Response(null,{status:response.status,headers:response.headers}) : response; }
}
export const GET = (request: Request) => download(request,false);
export const HEAD = (request: Request) => download(request,true);
export async function PUT(request: Request) {
  try {
    authorizeBriefingPublish(request);
    const {briefing,kind} = await selection(request);
    // Bind a Word upload to the exact text it was exported from, including concurrent edits.
    if (kind === 'word' && request.headers.get('if-match') !== briefingRevision(briefing)) {
      throw new BriefingError('正文已变化，请回读并确认 Word 对应当前版本。', 409);
    }
    const bytes = await readAssetBytes(request,kind);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const customMetadata: Record<string,string> = {sha256};
    if (kind === 'cover') {
      const view = new DataView(bytes.buffer);
      customMetadata.width = String(view.getUint32(16)); customMetadata.height = String(view.getUint32(20));
    }
    await assetBucket().put(assetKey(briefing,kind),bytes,{httpMetadata:{contentType:kind === 'word' ? WORD_TYPE : 'image/png'},customMetadata});
    return Response.json({date:briefing.date,kind,bytes:bytes.length,sha256}, {headers});
  } catch (error) { return failure(error); }
}
