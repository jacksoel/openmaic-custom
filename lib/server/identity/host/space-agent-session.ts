/**
 * Space Agent SSO as an owner-auth method.
 *
 * The session cookie (`openmaic_session`) is the browser credential. The
 * launch catalog presents a Bearer token instead; that header is read only
 * here, which is the one place a host method may read `Authorization`.
 */
import { createLogger } from '@/lib/logger';
import type {
  OwnerAuthMethod,
  OwnerAuthMethodResult,
  OwnerAuthRequest,
  OwnerPrincipal,
} from '@/lib/server/identity/types';
import { isStorableOwnerId } from '@/lib/server/identity/types';

import {
  LAUNCH_AUDIENCE,
  LAUNCH_ISSUER,
  SESSION_AUDIENCE,
  SESSION_COOKIE_NAME,
  SESSION_ISSUER,
} from '@/lib/sso/claims';
import { isJtiRevoked, isSubRevoked } from '@/lib/sso/denylist';
import { verifyHs256Jwt, type JwtPayload } from '@/lib/sso/jwt';
import {
  isSpaceAgentOwnerId,
  ownerIdForSubject,
  ownerRolesForPayload,
  sessionRolesFromPayload,
} from '@/lib/sso/owner';

const log = createLogger('SpaceAgentSso');

export interface SessionClaims {
  sub: string;
  sessionType: string | null;
  roles: string[];
  name?: string;
  email?: string;
  space: unknown;
  exp: number | null;
}

export type LaunchAuthorization =
  | { status: 'missing' }
  | { status: 'invalid'; reason: string }
  | { status: 'ok'; payload: JwtPayload };

export type SessionPresentation =
  | { status: 'missing' }
  | { status: 'invalid'; reason: string }
  | { status: 'ok'; claims: SessionClaims; principal: OwnerPrincipal };

function launchSecret(): string {
  const secret = process.env.MAIC_LAUNCH_SECRET?.trim();
  if (!secret) {
    throw new Error('MAIC_LAUNCH_SECRET is not set');
  }
  return secret;
}

function readCookie(headers: Headers, name: string): string | undefined {
  const encoded = headers.get('cookie');
  if (!encoded) return undefined;
  for (const item of encoded.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    const raw = item.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

function principalFor(payload: JwtPayload): OwnerPrincipal | undefined {
  if (typeof payload.sub !== 'string') return undefined;
  const ownerId = ownerIdForSubject(payload.sub);
  if (!ownerId || !isStorableOwnerId(ownerId)) return undefined;
  return {
    ownerId,
    kind: 'user',
    roles: ownerRolesForPayload(payload),
    assurance: 'verified',
    channel: 'sso',
  };
}

function claimsFor(payload: JwtPayload): SessionClaims {
  return {
    sub: String(payload.sub),
    sessionType: typeof payload.sessionType === 'string' ? payload.sessionType : null,
    roles: sessionRolesFromPayload(payload),
    ...(typeof payload.name === 'string' ? { name: payload.name } : {}),
    ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
    space: payload.space ?? null,
    exp: typeof payload.exp === 'number' ? payload.exp : null,
  };
}

function verifyAudience(
  payload: JwtPayload,
  issuer: string,
  audience: string,
): { ok: true } | { ok: false; reason: string } {
  if (payload.iss !== issuer || payload.aud !== audience) {
    return { ok: false, reason: 'invalid issuer or audience' };
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
    return { ok: false, reason: 'missing sub' };
  }
  const jti = typeof payload.jti === 'string' ? payload.jti : '';
  if ((jti && isJtiRevoked(jti)) || isSubRevoked(payload.sub)) {
    return { ok: false, reason: 'token revoked' };
  }
  return { ok: true };
}

function sessionFromToken(token: string | undefined): SessionPresentation {
  if (!token) return { status: 'missing' };
  const verified = verifyHs256Jwt(token, launchSecret());
  if (!verified.ok) return { status: 'invalid', reason: verified.reason };
  const audience = verifyAudience(verified.payload, SESSION_ISSUER, SESSION_AUDIENCE);
  if (!audience.ok) return { status: 'invalid', reason: audience.reason };
  const principal = principalFor(verified.payload);
  if (!principal) return { status: 'invalid', reason: 'missing sub' };
  return { status: 'ok', claims: claimsFor(verified.payload), principal };
}

/** Bearer launch JWT (`iss=space-agent`, `aud=openmaic`). Absent header is `missing`. */
export function verifyLaunchAuthorization(headers: Headers): LaunchAuthorization {
  const header = headers.get('authorization') ?? '';
  if (!header) return { status: 'missing' };
  if (!header.startsWith('Bearer ')) return { status: 'invalid', reason: 'expected Bearer token' };
  const token = header.slice('Bearer '.length).trim();
  if (!token) return { status: 'missing' };
  const verified = verifyHs256Jwt(token, launchSecret());
  if (!verified.ok) return { status: 'invalid', reason: verified.reason };
  const audience = verifyAudience(verified.payload, LAUNCH_ISSUER, LAUNCH_AUDIENCE);
  if (!audience.ok) return { status: 'invalid', reason: audience.reason };
  return { status: 'ok', payload: verified.payload };
}

/** Session cookie claims for `/api/whoami`. Does not read `Authorization`. */
export function readSessionPresentation(headers: Headers): SessionPresentation {
  return sessionFromToken(readCookie(headers, SESSION_COOKIE_NAME));
}

function resultFromSession(session: SessionPresentation): OwnerAuthMethodResult {
  if (session.status === 'missing') return { status: 'not-applicable' };
  if (session.status === 'invalid') return { status: 'invalid', reason: session.reason };
  return { status: 'authenticated', principal: session.principal };
}

export function spaceAgentSessionMethod(): OwnerAuthMethod {
  return {
    name: 'space-agent-session',
    async authenticate(req: OwnerAuthRequest): Promise<OwnerAuthMethodResult> {
      try {
        return resultFromSession(readSessionPresentation(req.headers));
      } catch (error) {
        log.error('Space Agent session could not be verified', error);
        throw error;
      }
    },
    async authenticateFromContext(): Promise<OwnerAuthMethodResult> {
      const { cookies } = await import('next/headers');
      const store = await cookies();
      return resultFromSession(sessionFromToken(store.get(SESSION_COOKIE_NAME)?.value));
    },
    describeStoredOwner(ownerId: string) {
      if (!isSpaceAgentOwnerId(ownerId)) return undefined;
      return { kind: 'user' as const };
    },
  };
}
