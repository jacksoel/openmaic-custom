import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { middleware } from '@/middleware';
import { configureOwnerAuthentication } from '@/lib/server/identity';
import { resetOwnerAuthenticationForTests } from '@/lib/server/identity/registry';
import { resolveRequestOwner } from '@/lib/server/identity/resolve';
import {
  readSessionPresentation,
  spaceAgentSessionMethod,
  verifyLaunchAuthorization,
} from '@/lib/server/identity/host/space-agent-session';
import { SESSION_COOKIE_NAME } from '@/lib/sso/claims';
import { buildSessionCookieOptions, mintSessionJwtFromLaunchPayload } from '@/lib/sso/cookies';
import { signHs256Jwt } from '@/lib/sso/jwt';
import { ownerIdForSubject } from '@/lib/sso/owner';
import { rowsToPublicClassrooms } from '@/lib/sso/public-classrooms';

const SECRET = 'test-launch-secret';

function launchToken(overrides: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  return signHs256Jwt(
    {
      iss: 'space-agent',
      aud: 'openmaic',
      sub: 'user-1',
      iat: now,
      exp: now + 60,
      jti: `launch-${Math.random()}`,
      name: 'Ada',
      email: 'ada@example.com',
      space: { groups: ['_instructor'], sessionId: 'sess-1' },
      ...overrides,
    },
    SECRET,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetOwnerAuthenticationForTests();
});

describe('Space Agent tokens', () => {
  it('accepts a signed launch token and rejects a bad signature or expiry', () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    const token = launchToken();
    const ok = verifyLaunchAuthorization(new Headers({ authorization: `Bearer ${token}` }));
    expect(ok.status).toBe('ok');

    const tampered = `${token.slice(0, -2)}aa`;
    const bad = verifyLaunchAuthorization(new Headers({ authorization: `Bearer ${tampered}` }));
    expect(bad).toMatchObject({ status: 'invalid', reason: 'invalid signature' });

    const expired = verifyLaunchAuthorization(
      new Headers({ authorization: `Bearer ${launchToken({ exp: 1 })}` }),
    );
    expect(expired).toMatchObject({ status: 'invalid', reason: 'token expired' });

    expect(verifyLaunchAuthorization(new Headers())).toEqual({ status: 'missing' });
  });

  it('rejects a launch token presented as a session cookie', () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    const session = readSessionPresentation(
      new Headers({ cookie: `${SESSION_COOKIE_NAME}=${launchToken()}` }),
    );
    expect(session).toMatchObject({ status: 'invalid', reason: 'invalid issuer or audience' });
  });

  it('stores a printable owner id and hashes a subject that is not storable', () => {
    expect(ownerIdForSubject('user-1')).toBe('sso:user-1');
    expect(ownerIdForSubject('ada@example.com')).toBe('sso:ada@example.com');
    const hashed = ownerIdForSubject('has space');
    expect(hashed).toMatch(/^sso:[0-9a-f]{64}$/);
  });
});

describe('session cookie', () => {
  it('is host-only and Lax until a parent domain is set', () => {
    expect(buildSessionCookieOptions()).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
    });
    expect(buildSessionCookieOptions().domain).toBeUndefined();
    expect(buildSessionCookieOptions().partitioned).toBeUndefined();
  });

  it('forces None, Secure, and Partitioned when MAIC_COOKIE_DOMAIN is set', () => {
    vi.stubEnv('MAIC_COOKIE_DOMAIN', '.coachingthegist.com');
    expect(buildSessionCookieOptions()).toMatchObject({
      domain: '.coachingthegist.com',
      sameSite: 'none',
      secure: true,
      partitioned: true,
    });
  });
});

describe('space-agent session method', () => {
  it('authenticates the session cookie and refuses a missing or broken one', async () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    configureOwnerAuthentication({
      methods: [spaceAgentSessionMethod()],
      anonymousFallback: false,
    });

    const session = mintSessionJwtFromLaunchPayload(
      {
        sub: 'user-1',
        name: 'Ada',
        email: 'ada@example.com',
        space: { groups: ['_instructor'] },
      },
      SECRET,
    );
    const authed = await resolveRequestOwner(
      new Request('http://localhost/api/stages', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${session}` },
      }),
    );
    expect(authed.ok).toBe(true);
    if (!authed.ok) return;
    expect(authed.principal.ownerId).toBe('sso:user-1');
    expect(authed.principal.kind).toBe('user');
    expect(authed.principal.assurance).toBe('verified');
    expect(authed.principal.roles.has('instructor')).toBe(true);
    expect(authed.principal.roles.has('course:publish')).toBe(true);

    const missing = await resolveRequestOwner(new Request('http://localhost/api/stages'));
    expect(missing).toMatchObject({ ok: false, status: 401, code: 'INVALID_CREDENTIAL' });

    const broken = await resolveRequestOwner(
      new Request('http://localhost/api/stages', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=not-a-jwt` },
      }),
    );
    expect(broken).toMatchObject({ ok: false, status: 401 });
  });

  it('does not mint an anonymous owner beside a session cookie', async () => {
    const response = await middleware(
      new NextRequest('http://localhost/', {
        headers: {
          accept: 'text/html',
          'sec-fetch-dest': 'document',
          cookie: `${SESSION_COOKIE_NAME}=present`,
        },
      }),
    );
    expect(response.headers.get('set-cookie') ?? '').not.toContain('anonymous_id');
  });
});

describe('public classroom rows', () => {
  it('keeps the launch-list shape', () => {
    expect(
      rowsToPublicClassrooms([
        { id: 'course-1', name: 'Algebra', owner_id: 'sso:user-1' },
        { id: 'course-2', name: '', owner_id: '' },
      ]),
    ).toEqual([
      {
        id: 'course-1',
        name: 'Algebra',
        instructor: 'sso:user-1',
        visibility: 'public',
        isOwner: false,
      },
      {
        id: 'course-2',
        name: 'course-2',
        instructor: 'Unknown',
        visibility: 'public',
        isOwner: false,
      },
    ]);
  });
});
