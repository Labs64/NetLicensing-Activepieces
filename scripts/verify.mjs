// Loads the built piece from an empty directory, the way Activepieces does, so
// that a dependency missing from the bundle fails here.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'piece-'));
try {
  cpSync('dist/package', dir, { recursive: true });
  const module = createRequire(import.meta.url)(join(dir, 'src/index.js'));
  const piece = Object.values(module).find((value) => value?.constructor?.name === 'Piece');
  assert.ok(piece, 'the bundle exports no Piece');
  const metadata = piece.metadata();
  const actions = Object.keys(metadata.actions).length;
  const triggers = Object.keys(metadata.triggers).length;
  assert.equal(actions, 62);
  assert.equal(triggers, 1);
  console.log(`OK: ${metadata.displayName} loads with ${actions} actions and ${triggers} trigger`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
