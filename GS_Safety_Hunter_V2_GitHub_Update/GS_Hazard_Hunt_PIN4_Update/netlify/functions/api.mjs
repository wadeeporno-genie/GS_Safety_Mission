import { createApi } from '../../server/api.mjs';
import { createNetlifyStore, createNetlifyFiles } from '../../server/storage-netlify.mjs';

export default async function handler(request, context) {
  try {
    return await createApi({
      store: createNetlifyStore(),
      files: createNetlifyFiles(),
      env: process.env,
      ip: () => context.ip || 'unknown',
      deployment: context.deploy ? {
        id: context.deploy.id,
        context: context.deploy.context,
        published: context.deploy.published,
      } : undefined,
    })(request);
  } catch (error) {
    console.error('Hazard backend unavailable:', error?.code || error?.name || 'Error');
    return Response.json({ error: 'ระบบบันทึกข้อมูลยังไม่พร้อม กรุณาตรวจการตั้งค่าฐานข้อมูลใน Netlify หรือติดต่อผู้ดูแล', code: 'BACKEND_UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
}

export const config = { path: '/api/*' };
