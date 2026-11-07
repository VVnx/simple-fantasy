import type { Briefing } from './briefings';
import { getBriefingEnv } from './briefing-runtime';
export interface BriefingCover {src:string; alt:string; width:number; height:number;}
export async function getBriefingCover(briefing: Pick<Briefing, 'date' | 'title'>): Promise<BriefingCover | undefined> {
  let object: R2Object | null;
  try { object = await getBriefingEnv().BUCKET?.head(`briefings/${briefing.date}/cover.png`) ?? null; }
  catch { return undefined; }
  if (!object) return undefined;
  const width = Number(object.customMetadata?.width), height = Number(object.customMetadata?.height);
  if (!(width > 0 && height > 0)) return undefined;
  return {src:`/briefing-covers/${briefing.date}.png`,alt:`${briefing.title} — ${briefing.date} NBA Fantasy 每日简报封面`,width,height};
}
