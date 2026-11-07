import { createHash } from 'node:crypto';
import { getBriefingEnv } from '@/lib/briefing-runtime';
import { BriefingError, type Briefing } from '@/lib/briefings';

export type BriefingAssetKind = 'word' | 'cover';
export const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MAX_ASSET_BYTES = 14_999_999;
export const briefingRevision = (briefing: Briefing) => createHash('sha256').update(briefing.title + '\0' + briefing.content).digest('hex');
export const assetKey = (briefing: Briefing, kind: BriefingAssetKind) =>
  kind === 'word' ? `briefings/${briefing.date}/${briefingRevision(briefing)}/word.docx` : `briefings/${briefing.date}/cover.png`;

export function assetBucket(): R2Bucket {
  const bucket = getBriefingEnv().BUCKET;
  if (!bucket) throw new BriefingError('文件存储暂时不可用，请稍后重试。', 503);
  return bucket;
}

// Optional attachments must not prevent reading an otherwise available article.
export async function assetInfo(briefing: Briefing, kind: BriefingAssetKind) {
  if (!getBriefingEnv().BUCKET) return null;
  try { return await assetBucket().head(assetKey(briefing, kind)); }
  catch { console.error('[briefing-assets] Attachment lookup failed'); return null; }
}

export async function readAssetBytes(request: Request, kind: BriefingAssetKind) {
  const expected = kind === 'word' ? WORD_TYPE : 'image/png';
  if (request.headers.get('content-type')?.split(';')[0].trim() !== expected) {
    throw new BriefingError(`请上传 ${kind === 'word' ? 'DOCX 文档' : 'PNG 封面'}。`, 415);
  }
  if (Number(request.headers.get('content-length')) > MAX_ASSET_BYTES) throw new BriefingError('文件必须小于 15 MB。', 413);
  if (!request.body) throw new BriefingError('文件不能为空。', 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_ASSET_BYTES) { await reader.cancel(); throw new BriefingError('文件必须小于 15 MB。', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  if (kind === 'word') {
    const names = new TextDecoder('latin1').decode(bytes);
    if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4 || !names.includes('[Content_Types].xml') || !names.includes('word/document.xml')) {
      throw new BriefingError('文件不是有效的 DOCX 文档。', 400);
    }
  } else {
    if (bytes.length < 24 || ![137,80,78,71,13,10,26,10].every((b,i) => bytes[i] === b) || new TextDecoder().decode(bytes.slice(12,16)) !== 'IHDR') {
      throw new BriefingError('文件不是有效的 PNG 图片。', 400);
    }
    const view = new DataView(bytes.buffer);
    if (!view.getUint32(16) || !view.getUint32(20)) throw new BriefingError('封面尺寸无效。', 400);
  }
  return bytes;
}
