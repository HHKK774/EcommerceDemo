import type { Kysely } from 'kysely';
import { Migrator, type MigrationProvider } from 'kysely/migration';
import type { Database } from './schema.js';
import * as databaseFoundation from './migrations/001_database_foundation.js';
import * as membershipBenefits from './migrations/002_membership_benefits.js';
import * as customWork from './migrations/003_custom_work.js';
import * as phoneVerificationChallenges from './migrations/004_phone_verification_challenges.js';
import * as reconcileCustomOrderCancellations from './migrations/005_reconcile_custom_order_cancellations.js';
import * as checkpoint5 from './migrations/005z_checkpoint5_consignment_storage_verification.js';
import * as notificationsReleaseQuality from './migrations/006_notifications_release_quality.js';
import * as reconcileStoragePickupRequests from './migrations/007_reconcile_storage_pickup_requests.js';
import * as storagePickupDualConfirmation from './migrations/008_storage_pickup_dual_confirmation.js';

const provider: MigrationProvider = {
  async getMigrations() { return { '001_database_foundation': databaseFoundation, '002_membership_benefits': membershipBenefits, '003_custom_work': customWork, '004_phone_verification_challenges':phoneVerificationChallenges, '005_reconcile_custom_order_cancellations':reconcileCustomOrderCancellations, '005z_checkpoint5_consignment_storage_verification':checkpoint5, '006_notifications_release_quality':notificationsReleaseQuality, '007_reconcile_storage_pickup_requests':reconcileStoragePickupRequests, '008_storage_pickup_dual_confirmation':storagePickupDualConfirmation }; },
};

export async function migrateToLatest(db: Kysely<Database>): Promise<void> {
  const { error, results } = await new Migrator({ db, provider }).migrateToLatest();
  for (const result of results ?? []) {
    if (result.status === 'Error') throw new Error(`Migration ${result.migrationName} failed`);
  }
  if (error) throw error;
}
