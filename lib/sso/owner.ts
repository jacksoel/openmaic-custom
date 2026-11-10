import { createHash } from 'crypto';

import { OWNER_ROLES, isStorableOwnerId } from '@/lib/server/identity/types';

import { groupsToRoles } from '@/lib/sso/groups';
import type { JwtPayload } from '@/lib/sso/jwt';

const OWNER_PREFIX = 'sso:';

/** Stable owner id for a Space Agent subject. Hashed when `sub` is not storable as-is. */
export function ownerIdForSubject(sub: string): string | undefined {
  const trimmed = sub.trim();
  if (!trimmed) return undefined;
  const direct = `${OWNER_PREFIX}${trimmed}`;
  if (isStorableOwnerId(direct)) return direct;
  return `${OWNER_PREFIX}${createHash('sha256').update(trimmed).digest('hex')}`;
}

export function isSpaceAgentOwnerId(ownerId: string): boolean {
  return ownerId.startsWith(OWNER_PREFIX) && isStorableOwnerId(ownerId);
}

export function groupsFromPayload(payload: JwtPayload): string[] {
  const space =
    payload.space && typeof payload.space === 'object'
      ? (payload.space as Record<string, unknown>)
      : {};
  return Array.isArray(space.groups) ? space.groups.map(String) : [];
}

/** Roles named on the session token, or mapped from `space.groups` on a launch token. */
export function sessionRolesFromPayload(payload: JwtPayload): string[] {
  if (Array.isArray(payload.roles)) {
    const named = payload.roles.filter((role): role is string => typeof role === 'string');
    if (named.length > 0) return named;
  }
  return groupsToRoles(groupsFromPayload(payload));
}

/** Owner-seam roles. Instructors and admins may publish courses. */
export function ownerRolesForPayload(payload: JwtPayload): Set<string> {
  const roles = new Set(sessionRolesFromPayload(payload));
  if (roles.has('admin') || roles.has('instructor')) {
    roles.add(OWNER_ROLES.coursePublish);
  }
  return roles;
}
