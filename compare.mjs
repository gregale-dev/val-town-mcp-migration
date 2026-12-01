import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

try {
  const [before, after] = process.argv.slice(2);
  assert.ok(before && after, 'Usage: npm run compare -- before.json after.json');
  const read = (file) => {
    const snapshot = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(snapshot.protocols, ['2026-07-28', '2025-11-25'], 'A snapshot must cover both client versions');
    assert.equal(snapshot.contract?.name, 'add', 'A snapshot must cover the add tool');
    return snapshot.contract;
  };
  assert.ok(isDeepStrictEqual(read(before), read(after)), 'Input schema, output schema, or tool result changed');
  console.log('Both snapshots match: tool name, input/output schema and exact sample result.');
} catch (error) {
  console.error(`Comparison failed: ${error.message}`);
  process.exitCode = 1;
}
