import type { APIRoute } from 'astro';
import { clearSessionCookie, destroySession } from '../../../lib/auth';

export const GET: APIRoute = ({ request }) => {
  destroySession(request);
  return new Response(null, {
    status: 302,
    headers: {
      'Location': '/login',
      'Set-Cookie': clearSessionCookie(),
    },
  });
};
