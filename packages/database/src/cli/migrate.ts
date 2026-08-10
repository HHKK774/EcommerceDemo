import { openDatabase } from '../connection.js';
import { migrateToLatest } from '../migrate.js';
import { databaseFilename } from './options.js';

const filename = await databaseFilename(process.argv.slice(2));
const db = openDatabase({ filename });
try {
  await migrateToLatest(db);
  console.log(`Migrated ${filename}`);
} finally { await db.destroy(); }
