import { NextRequest } from 'next/server';

import { API_ERROR_CODES, apiError, apiSuccess } from '@/lib/server/api-response';
import { readSessionPresentation } from '@/lib/server/identity/host/space-agent-session';

/**
 * GET /api/whoami — identity behind the current Space Agent SSO session.
 */
export async function GET(request: NextRequest) {
  if (!process.env.MAIC_LAUNCH_SECRET?.trim()) {
    return apiError(
      API_ERROR_CODES.INTERNAL_ERROR,
      503,
      'SSO not configured (MAIC_LAUNCH_SECRET missing)',
    );
  }

  let session: ReturnType<typeof readSessionPresentation>;
  try {
    session = readSessionPresentation(request.headers);
  } catch {
    return apiError(
      API_ERROR_CODES.INTERNAL_ERROR,
      503,
      'SSO not configured (MAIC_LAUNCH_SECRET missing)',
    );
  }

  if (session.status === 'missing') {
    return apiError(API_ERROR_CODES.UNAUTHENTICATED, 401, 'No SSO session cookie');
  }
  if (session.status === 'invalid') {
    return apiError(API_ERROR_CODES.UNAUTHENTICATED, 401, `Invalid SSO session: ${session.reason}`);
  }

  const { claims } = session;
  return apiSuccess({
    sub: claims.sub,
    sessionType: claims.sessionType,
    roles: claims.roles,
    ...(claims.name ? { name: claims.name } : {}),
    ...(claims.email ? { email: claims.email } : {}),
    space: claims.space,
    exp: claims.exp,
  });
}
