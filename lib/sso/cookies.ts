import { randomUUID } from 'crypto';

import { cookiesAreSecure } from '@/lib/server/cookie-secure';

import {
  SESSION_AUDIENCE,
  SESSION_COOKIE_NAME,
  SESSION_ISSUER,
  SESSION_TTL_SECONDS,
} from '@/lib/sso/claims';
import { groupsToRoles } from '@/lib/sso/groups';
import { signHs256Jwt, type JwtPayload } from '@/lib/sso/jwt';

export interface SessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
  path: '/';
  maxAge: number;
  domain?: string;
  partitioned?: true;
}

/**
 * Session cookie for the Space Agent iframe.
 *
 * `MAIC_COOKIE_DOMAIN` turns on the cross-origin path: SameSite=None, Secure,
 * and Partitioned (CHIPS). Without a domain the cookie is host-only and Lax.
 */
export function buildSessionCookieOptions(): SessionCookieOptions {
  const cookieDomain = process.env.MAIC_COOKIE_DOMAIN?.trim() || undefined;
  const sameSiteEnv = process.env.MAIC_COOKIE_SAMESITE?.trim().toLowerCase();
  const sameSite =
    sameSiteEnv === 'lax' || sameSiteEnv === 'strict' || sameSiteEnv === 'none'
      ? sameSiteEnv
      : cookieDomain
        ? 'none'
        : 'lax';
  const partitionedEnv = process.env.MAIC_COOKIE_PARTITIONED?.trim().toLowerCase();
  const partitioned =
    Boolean(cookieDomain) &&
    partitionedEnv !== 'false' &&
    partitionedEnv !== '0' &&
    partitionedEnv !== 'no';
  const secure = Boolean(cookieDomain) || sameSite === 'none' || cookiesAreSecure();

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    ...(partitioned ? { partitioned: true as const } : {}),
  };
}

export function mintSessionJwtFromLaunchPayload(launchPayload: JwtPayload, secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const space =
    launchPayload.space && typeof launchPayload.space === 'object'
      ? (launchPayload.space as Record<string, unknown>)
      : {};
  const rawGroups = Array.isArray(space.groups) ? space.groups.map(String) : [];
  const roles = groupsToRoles(rawGroups);

  const sessionPayload: JwtPayload = {
    sub: String(launchPayload.sub),
    iss: SESSION_ISSUER,
    aud: SESSION_AUDIENCE,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    jti: randomUUID(),
    sessionType: 'sso',
    roles,
    ...(typeof launchPayload.name === 'string' ? { name: launchPayload.name } : {}),
    ...(typeof launchPayload.email === 'string' ? { email: launchPayload.email } : {}),
    space: {
      ...(Array.isArray(space.groups) ? { groups: rawGroups } : {}),
      ...(space.sessionId ? { sessionId: String(space.sessionId) } : {}),
      ...(typeof launchPayload.jti === 'string' ? { launchJti: launchPayload.jti } : {}),
    },
  };

  return signHs256Jwt(sessionPayload, secret);
}

export { SESSION_COOKIE_NAME };
