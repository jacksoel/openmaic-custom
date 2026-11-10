import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET as launchList } from '@/app/api/classroom/launch-list/route';
import { GET as redeemLaunch } from '@/app/api/access-code/sso/route';
import { GET as whoami } from '@/app/api/whoami/route';
import { middleware } from '@/middleware';
import { SESSION_COOKIE_NAME } from '@/lib/sso/claims';
import { mintSessionJwtFromLaunchPayload } from '@/lib/sso/cookies';
import { signHs256Jwt } from '@/lib/sso/jwt';
import { listPublicClassrooms } from '@/lib/server/sso/public-classrooms';

vi.mock('@/lib/server/sso/public-classrooms', () => ({
  listPublicClassrooms: vi.fn(),
}));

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
      space: { groups: ['_admin'] },
      ...overrides,
    },
    SECRET,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(listPublicClassrooms).mockReset();
});

describe('GET /api/classroom/launch-list', () => {
  it('returns public classrooms for a valid bearer token', async () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    vi.mocked(listPublicClassrooms).mockResolvedValue([
      {
        id: 'course-1',
        name: 'Algebra',
        instructor: 'sso:user-1',
        visibility: 'public',
        isOwner: false,
      },
    ]);

    const response = await launchList(
      new NextRequest('http://localhost/api/classroom/launch-list', {
        headers: { authorization: `Bearer ${launchToken()}` },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      classrooms: [
        {
          id: 'course-1',
          name: 'Algebra',
          instructor: 'sso:user-1',
          visibility: 'public',
          isOwner: false,
        },
      ],
    });
  });

  it('rejects a missing or invalid token and an unconfigured secret', async () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    const missing = await launchList(new NextRequest('http://localhost/api/classroom/launch-list'));
    expect(missing.status).toBe(401);

    const invalid = await launchList(
      new NextRequest('http://localhost/api/classroom/launch-list', {
        headers: { authorization: 'Bearer nope' },
      }),
    );
    expect(invalid.status).toBe(401);

    vi.stubEnv('MAIC_LAUNCH_SECRET', '');
    const unconfigured = await launchList(
      new NextRequest('http://localhost/api/classroom/launch-list', {
        headers: { authorization: `Bearer ${launchToken()}` },
      }),
    );
    expect(unconfigured.status).toBe(503);
  });

  it('is reachable without an access-code cookie', async () => {
    vi.stubEnv('ACCESS_CODE', 'gate');
    const response = await middleware(
      new NextRequest('http://localhost/api/classroom/launch-list'),
    );
    expect(response.status).not.toBe(401);
  });
});

describe('GET /api/whoami', () => {
  it('returns the session claims', async () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    const session = mintSessionJwtFromLaunchPayload(
      { sub: 'user-1', name: 'Ada', email: 'ada@example.com', space: { groups: ['_admin'] } },
      SECRET,
    );
    const response = await whoami(
      new NextRequest('http://localhost/api/whoami', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${session}` },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      success: boolean;
      sub: string;
      sessionType: string;
      roles: string[];
      name: string;
      email: string;
      exp: number;
    };
    expect(body.success).toBe(true);
    expect(body.sub).toBe('user-1');
    expect(body.sessionType).toBe('sso');
    expect(body.roles).toEqual(['admin']);
    expect(body.name).toBe('Ada');
    expect(body.email).toBe('ada@example.com');
    expect(typeof body.exp).toBe('number');
  });

  it('rejects a missing cookie', async () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    const response = await whoami(new NextRequest('http://localhost/api/whoami'));
    expect(response.status).toBe(401);
  });
});

describe('GET /api/access-code/sso', () => {
  it('sets the session cookie and redirects once per launch token', async () => {
    vi.stubEnv('MAIC_LAUNCH_SECRET', SECRET);
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://openmaic.example');
    const token = launchToken({ jti: 'once-1' });
    const first = await redeemLaunch(
      new NextRequest(
        `http://localhost/api/access-code/sso?token=${encodeURIComponent(token)}&redirect=/classroom`,
      ),
    );
    expect(first.status).toBe(307);
    expect(first.headers.get('location')).toBe('https://openmaic.example/classroom');
    expect(first.headers.get('set-cookie')).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(first.headers.get('x-maic-role-resolved')).toBe('admin');

    const second = await redeemLaunch(
      new NextRequest(`http://localhost/api/access-code/sso?token=${encodeURIComponent(token)}`),
    );
    expect(second.status).toBe(401);
  });
});
