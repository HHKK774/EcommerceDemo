import type { Kysely } from 'kysely';
import { Migrator, type MigrationProvider } from 'kysely/migration';
import type { Database } from './schema.js';
import * as databaseFoundation from './migrations/001_database_foundation.js';
import * as membershipBenefits from './migrations/002_membership_benefits.js';
import * as customWork from './migrations/003_custom_work.js';
import * as phoneVerificationChallenges from './migrations/004_phone_verification_challenges.js';

const provider: MigrationProvider = {
  async getMigrations() { return { '001_database_foundation': databaseFoundation, '002_membership_benefits': membershipBenefits, '003_custom_work': customWork, '004_phone_verification_challenges':phoneVerificationChallenges }; },
};

export async function migrateToLatest(db: Kysely<Database>): Promise<void> {
  const { error, results } = await new Migrator({ db, provider }).migrateToLatest();
  for (const result of results ?? []) {
    if (result.status === 'Error') throw new Error(`Migration ${result.migrationName} failed`);
  }
  if (error) throw error;
}
