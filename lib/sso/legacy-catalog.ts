/**
 * How a June file classroom meets the Space Agent launch catalog.
 * Public and not archived is the old launch-list filter. The instructor is
 * the file's owner name, then its owner id.
 */
export function legacyClassroomCatalog(file: object): {
  publish: boolean;
  instructor: string | null;
} {
  const record = file as Record<string, unknown>;
  const named = typeof record.ownerName === 'string' ? record.ownerName.trim() : '';
  const ownerId = typeof record.ownerId === 'string' ? record.ownerId.trim() : '';
  return {
    publish: record.visibility === 'public' && record.lifecycleState !== 'archived',
    instructor: named || ownerId || null,
  };
}
