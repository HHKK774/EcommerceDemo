import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function up<DB>(db:Kysely<DB>):Promise<void>{
  await sql`update storages
    set status=case when expires_at is not null and expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now') then 'overdue' else 'stored' end,
        version=version+1,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    where status='pickup_pending'`.execute(db);
}

export async function down<DB>(_db:Kysely<DB>):Promise<void>{}
