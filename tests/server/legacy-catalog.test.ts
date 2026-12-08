import { describe, expect, it } from 'vitest';

import { legacyClassroomCatalog } from '@/lib/sso/legacy-catalog';

describe('legacy classroom catalog', () => {
  it('publishes a public classroom that is not archived', () => {
    expect(
      legacyClassroomCatalog({
        visibility: 'public',
        lifecycleState: 'active',
        ownerName: ' Ada ',
        ownerId: 'user-1',
      }),
    ).toEqual({ publish: true, instructor: 'Ada' });
  });

  it('keeps an archived public classroom out of the launch catalog', () => {
    expect(
      legacyClassroomCatalog({
        visibility: 'public',
        lifecycleState: 'archived',
        ownerId: 'user-1',
      }),
    ).toEqual({ publish: false, instructor: 'user-1' });
  });

  it('leaves enrolled, pending, and private classrooms unpublished', () => {
    for (const visibility of ['enrolled', 'pending', 'private', undefined]) {
      expect(legacyClassroomCatalog({ visibility, ownerName: '' }).publish).toBe(false);
    }
  });

  it('falls back to the owner id when the file has no owner name', () => {
    expect(legacyClassroomCatalog({ visibility: 'public', ownerId: ' user-9 ' })).toEqual({
      publish: true,
      instructor: 'user-9',
    });
  });
});
