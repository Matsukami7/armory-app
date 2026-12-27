import type { APIRoute } from 'astro';
import { checkPassword, createSession, makeSessionCookie } from '../../../lib/auth';
import { clearLoginFailures, isLoginBlocked, recordLoginFailure } from '../../../lib/rate-limit';

export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  const form = await request.formData();
  const password = form.get('password')?.toString() ?? '';

  // No awaits from here to recordLoginFailure, so parallel guesses can't slip past the limit.
  if (isLoginBlocked(clientAddress)) return redirect('/login?error=locked');

  if (!checkPassword(password)) {
    recordLoginFailure(clientAddress);
    return redirect('/login?error=wrong');
  }

  clearLoginFailures(clientAddress);
  return new Response(null, {
    status: 302,
    headers: {
      'Location': '/',
      'Set-Cookie': makeSessionCookie(createSession()),
    },
  });
};
