import type { APIRoute } from 'astro';
import { snapshotDatabase } from '../../../lib/backup';

export const GET: APIRoute = async () => {
  const body = await snapshotDatabase();
  const date = new Date().toISOString().split('T')[0];

  return new Response(new Uint8Array(body), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="armory-backup-${date}.db"`,
      'Content-Length': body.length.toString(),
      'Cache-Control': 'no-store',
    },
  });
};
