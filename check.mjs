import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {
  Client as ModernClient,
  StreamableHTTPClientTransport as ModernTransport,
} from '@modelcontextprotocol/client';
import { Client as LegacyClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as LegacyTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const usage = 'Usage: npm run check -- https://public.example/mcp';
const body = [{ type: 'text', text: '5' }];
const expected = { sum: 5 };
const info = { name: 'mcp-cutover-check', version: '1.0.0' };

function endpoint(value) {
  assert.ok(value, usage);
  const url = new URL(value);
  const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  assert.ok(url.protocol === 'https:' || local, 'Use HTTPS except for local testing');
  assert.ok(!url.username && !url.password && !url.search && !url.hash, 'Use a public URL without credentials, a query, or a fragment');
  return url;
}

// Do not send a tool request to a different URL after a redirect, or wait
// indefinitely on a partial response. The two SDKs still handle MCP framing.
function directFetch(resource, init) {
  const deadline = AbortSignal.timeout(15000);
  const signal = init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline;
  return fetch(resource, { ...init, signal, redirect: 'error' });
}

async function check(client, transport, version, negotiated) {
  try {
    await client.connect(transport, { timeout: 15000 });
    assert.equal(negotiated(), version, 'Unexpected negotiated MCP version');
    const { tools, nextCursor } = await client.listTools({}, { timeout: 15000 });
    assert.ok(!nextCursor, 'This fixture expects a single catalog page');
    const tool = tools.find(entry => entry.name === 'add');
    assert.ok(tool, 'Missing add tool');
    const { inputSchema, outputSchema } = tool;
    assert.equal(inputSchema.type, 'object');
    assert.deepEqual([...inputSchema.required].sort(), ['a', 'b']);
    assert.deepEqual(Object.keys(inputSchema.properties).sort(), ['a', 'b']);
    assert.equal(inputSchema.properties.a.type, 'number');
    assert.equal(inputSchema.properties.b.type, 'number');
    const result = await client.callTool({ name: 'add', arguments: { a: 2, b: 3 } }, undefined, { timeout: 15000 });
    assert.ok(!result.isError, 'add returned an error');
    assert.deepEqual(result.content, body);
    assert.deepEqual(result.structuredContent, expected);
    return { protocol: version, contract: { name: tool.name, inputSchema, outputSchema, content: result.content, structuredContent: result.structuredContent } };
  } finally {
    await client.close();
  }
}

async function main() {
  const url = endpoint(process.argv[2]);
  const modern = new ModernClient(info, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  const legacy = new LegacyClient(info);
  const legacyTransport = new LegacyTransport(url, { fetch: directFetch });
  const first = await check(modern, new ModernTransport(url, { fetch: directFetch }), '2026-07-28', () => modern.getNegotiatedProtocolVersion());
  const second = await check(legacy, legacyTransport, '2025-11-25', () => legacyTransport.protocolVersion);
  assert.ok(isDeepStrictEqual(first.contract, second.contract), 'Tool contract differs between client versions');
  process.stdout.write(JSON.stringify({ protocols: [first.protocol, second.protocol], contract: first.contract }, null, 2) + '\n');
}

main().catch(error => {
  console.error(`MCP check failed: ${error.message}`);
  process.exitCode = 1;
});
