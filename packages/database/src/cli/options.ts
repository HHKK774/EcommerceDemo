import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export async function databaseFilename(argv: readonly string[]): Promise<string> {
  const flag = argv.indexOf('--database');
  const supplied = flag >= 0 ? argv[flag + 1] : undefined;
  const filename = resolve(supplied ?? 'data/ecommerce.sqlite');
  await mkdir(dirname(filename), { recursive: true });
  return filename;
}
