import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function up<DB>(db:Kysely<DB>):Promise<void>{
  await sql`create table storage_pickup_confirmations (
    id text primary key,
    token_id text not null unique references verification_tokens(id) on delete restrict,
    storage_id text not null references storages(id) on delete restrict,
    member_id text not null references members(id) on delete restrict,
    store_id text not null references stores(id) on delete restrict,
    verifier_id text not null references staff_accounts(id) on delete restrict,
    status text not null check(status in ('pending_member','confirmed')),
    store_request_key text not null unique,
    member_request_key text unique,
    store_confirmed_at text not null,
    member_confirmed_at text,
    created_at text not null,
    updated_at text not null
  ) strict`.execute(db);
  await sql`create index storage_pickup_confirmations_member_idx on storage_pickup_confirmations(member_id,status,created_at)`.execute(db);
}

export async function down<DB>(db:Kysely<DB>):Promise<void>{await sql`drop table if exists storage_pickup_confirmations`.execute(db)}
