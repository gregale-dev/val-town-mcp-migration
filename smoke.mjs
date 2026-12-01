import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const starter = process.argv[2];
assert.ok(starter, 'Usage: node smoke.mjs /path/to/installed/mcp-server-node');
const directory = mkdtempSync(join(tmpdir(), 'mcp-cutover-'));
const children = [];
let redirect;

async function boot() {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: resolve(starter), env: { ...process.env, PORT: '0', MCP_BIND_ADDRESS: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.push(child);
  const input = createInterface({ input: child.stdout });
  try {
    const port = await Promise.race([
      (async () => {
        for await (const line of input) {
          let event;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.event === 'mcp_listening') return event.port;
        }
        throw new Error('Starter exited before listening');
      })(),
      once(child, 'exit').then(([code]) => { throw new Error(`Starter exited: ${code}`); }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Starter did not listen within 10s')), 10000).unref()),
    ]);
    return `http://127.0.0.1:${port}/mcp`;
  } finally {
    input.close();
    child.stdout.resume();
  }
}
const invoke = (file, ...args) => spawnSync(process.execPath, [fileURLToPath(new URL(file, import.meta.url)), ...args], {
  encoding: 'utf8', timeout: 70000,
});
try {
  const oldUrl = await boot();
  const newUrl = await boot();
  const oldFile = join(directory, 'old.json');
  const newFile = join(directory, 'new.json');
  for (const [url, file] of [[oldUrl, oldFile], [newUrl, newFile]]) {
    const result = invoke('./check.mjs', url);
    assert.equal(result.status, 0, result.stderr);
    writeFileSync(file, result.stdout);
  }
  const match = invoke('./compare.mjs', oldFile, newFile);
  assert.equal(match.status, 0, match.stderr);
  console.log(match.stdout.trim());
  const mismatch = JSON.parse(readFileSync(newFile));
  mismatch.contract.inputSchema.properties.a.type = 'string';
  writeFileSync(newFile, JSON.stringify(mismatch));
  const comparison = invoke('./compare.mjs', oldFile, newFile);
  assert.equal(comparison.status, 1, comparison.stderr);
  assert.match(comparison.stderr, /Input schema, output schema, or tool result changed/);
  redirect = createServer((_, response) => {
    response.writeHead(307, { Location: newUrl }).end();
  }).listen(0, '127.0.0.1');
  await once(redirect, 'listening');
  // Invoke asynchronously so this process can serve the redirect request.
  const check = spawn(process.execPath, [fileURLToPath(new URL('./check.mjs', import.meta.url)), `http://127.0.0.1:${redirect.address().port}/mcp`], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(check);
  let requests = 0;
  redirect.on('request', () => { requests++; });
  let stderr = '';
  check.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const [code] = await once(check, 'close');
  assert.ok(requests > 0, 'Expected a request to the local redirect');
  assert.equal(code, 1);
  assert.match(stderr, /MCP check failed/);
  console.log('Changed schema and redirect rejected.');
} finally {
  redirect?.close();
  for (const child of children) if (child.exitCode === null) child.kill();
  rmSync(directory, { recursive: true, force: true });
}
