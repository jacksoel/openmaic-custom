import { NextRequest } from 'next/server';

import { API_ERROR_CODES, apiError, apiSuccess } from '@/lib/server/api-response';
import { verifyLaunchAuthorization } from '@/lib/server/identity/host/space-agent-session';
import { createLogger } from '@/lib/logger';
import { listPublicClassrooms } from '@/lib/server/sso/public-classrooms';

const log = createLogger('Classroom Launch List API');

/**
 * GET /api/classroom/launch-list
 *
 * Space Agent launch catalog. Authenticated with a Bearer launch JWT
 * (iss=space-agent, aud=openmaic, HS256 with MAIC_LAUNCH_SECRET) instead of a
 * session cookie — the caller is a server, not a browser. Middleware lets the
 * path through; this route verifies the token.
 *
 * Returns public, non-tombstoned courses. Space Agent wraps each id into an
 * /api/access-code/sso launch URL.
 */
export async function GET(req: NextRequest) {
  if (!process.env.MAIC_LAUNCH_SECRET?.trim()) {
    return apiError(
      API_ERROR_CODES.INTERNAL_ERROR,
      503,
      'SSO not configured (MAIC_LAUNCH_SECRET missing)',
    );
  }

  let launch: ReturnType<typeof verifyLaunchAuthorization>;
  try {
    launch = verifyLaunchAuthorization(req.headers);
  } catch (error) {
    log.error('Launch token verification failed:', error);
    return apiError(
      API_ERROR_CODES.INTERNAL_ERROR,
      503,
      'SSO not configured (MAIC_LAUNCH_SECRET missing)',
    );
  }

  if (launch.status === 'missing') {
    return apiError(API_ERROR_CODES.UNAUTHENTICATED, 401, 'Missing Bearer launch token');
  }
  if (launch.status === 'invalid') {
    return apiError(API_ERROR_CODES.UNAUTHENTICATED, 401, `Invalid launch token: ${launch.reason}`);
  }

  try {
    const classrooms = await listPublicClassrooms();
    return apiSuccess({ classrooms });
  } catch (error) {
    log.error('Failed to build launch list:', error);
    return apiError(API_ERROR_CODES.INTERNAL_ERROR, 500, 'Failed to build launch list');
  }
}
