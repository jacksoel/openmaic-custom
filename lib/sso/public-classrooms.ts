export interface PublicClassroom {
  id: string;
  name: string;
  instructor: string;
  visibility: 'public';
  isOwner: false;
}

/** Launch-list rows. An empty name falls back to the id; a missing owner reads as Unknown. */
export function rowsToPublicClassrooms(
  rows: readonly { id: string; name: string; owner_id: string }[],
): PublicClassroom[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name || row.id,
    instructor: row.owner_id || 'Unknown',
    visibility: 'public',
    isOwner: false,
  }));
}
