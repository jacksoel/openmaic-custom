/**
 * Published courses for the Space Agent launch catalog.
 *
 * "Public" is `stage_meta.is_public`. A tombstone (`deleted_at`) is the
 * archive: those courses are omitted. There is no separate lifecycle table.
 */
import { getStageAccessDb } from '@/lib/server/stage-access';
import { rowsToPublicClassrooms, type PublicClassroom } from '@/lib/sso/public-classrooms';

export type { PublicClassroom };
export { rowsToPublicClassrooms };

interface PublicClassroomRow extends Record<string, unknown> {
  id: string;
  name: string;
  owner_id: string;
}

const PUBLIC_CLASSROOMS_SQL = `
  SELECT d.id, d.name, m.owner_id
    FROM stage_meta m
    JOIN document_stages d ON d.id = m.stage_id
   WHERE m.is_public = true
     AND m.deleted_at IS NULL
   ORDER BY d.name, d.id
`;

export async function listPublicClassrooms(): Promise<PublicClassroom[]> {
  const db = await getStageAccessDb();
  const result = await db.query<PublicClassroomRow>(PUBLIC_CLASSROOMS_SQL);
  return rowsToPublicClassrooms(result.rows);
}
