import { sql,type Kysely } from 'kysely';

export async function up(db:Kysely<unknown>):Promise<void>{
  await sql.raw(`create table phone_verification_challenges (
    id text primary key,
    phone text not null,
    purpose text not null check(purpose in ('bind_identity')),
    code_hash text not null,
    status text not null check(status in ('pending_delivery','delivered','consumed','superseded','delivery_failed')),
    delivery_id text,
    failed_attempts integer not null default 0 check(failed_attempts between 0 and 5),
    expires_at text not null,
    consumed_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check((status = 'consumed') = (consumed_at is not null))
  ) strict`).execute(db);
  await sql.raw(`create index phone_challenges_lookup_idx on phone_verification_challenges(phone,purpose,status,expires_at desc)`).execute(db);
}

export async function down(db:Kysely<unknown>):Promise<void>{await sql.raw('drop table if exists phone_verification_challenges').execute(db);}
