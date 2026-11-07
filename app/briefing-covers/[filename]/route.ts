import { GET as getAsset, HEAD as headAsset } from '@/app/api/briefing-assets/route';
export const dynamic = 'force-dynamic';
type Context = {params:Promise<{filename:string}>};
async function forward(request: Request, context: Context, head: boolean) {
  const {filename} = await context.params;
  if (!/^\d{4}-\d{2}-\d{2}\.png$/.test(filename)) return new Response(null,{status:404});
  const url = new URL(request.url);
  url.pathname = '/api/briefing-assets'; url.search = '';
  url.searchParams.set('date',filename.slice(0,10)); url.searchParams.set('kind','cover');
  return (head ? headAsset : getAsset)(new Request(url,request));
}
export const GET = (request: Request, context: Context) => forward(request,context,false);
export const HEAD = (request: Request, context: Context) => forward(request,context,true);
