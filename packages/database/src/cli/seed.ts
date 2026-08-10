import { openDatabase } from '../connection.js';
import { migrateToLatest } from '../migrate.js';
import { seedDatabase } from '../seed.js';
import { databaseFilename } from './options.js';

const filename = await databaseFilename(process.argv.slice(2));
const db = openDatabase({ filename });
try {
  await migrateToLatest(db);
  await seedDatabase(db);
  console.log(`Seeded ${filename}`);
} finally { await db.destroy(); }
