# Val Town MCP migration: client compatibility check

Use these checks to move a public, stateless Streamable HTTP MCP endpoint without changing its tool contract. The fixture exercises the Gregale Node starter's harmless `add` tool. It sends `{ a: 2, b: 3 }` and expects text `5` and structured output `{ "sum": 5 }`.

Use Node.js 22 or later. Install the pinned clients with `npm ci`. To run the same server used in the local smoke test:

```sh
git clone https://github.com/gregale-dev/mcp-server-node.git ../mcp-server-node
git -C ../mcp-server-node checkout 2d7a93e30de5afd429f423328742b97ad90e2550
(cd ../mcp-server-node && npm ci)
node smoke.mjs ../mcp-server-node
```

To migrate your own server, adapt the expected tool name, schemas, and arguments in `check.mjs` and the expected tool name in `compare.mjs`. Pick a harmless call with a deterministic response. See the [migration guide](https://gregale.dev/articles/migrate-val-town-mcp-server-to-gregale) for the staging and cutover order. Compare the old endpoint and a directly addressed candidate before switching any caller:

```sh
npm run --silent check -- "$OLD_MCP_URL" > old.json
npm run --silent check -- "$NEW_MCP_URL" > new.json
npm run --silent compare -- old.json new.json
```

Checks fail if either SDK cannot negotiate the intended protocol, a schema changes, the exact fixture output differs, or an endpoint redirects. The fixture does not test resources, prompts, auth, sessionful servers, or the older HTTP+SSE transport. Both protocols here use Streamable HTTP. The local smoke test uses two independent copies of the same starter, not hosted Val Town or Gregale; the redirect test uses a local 307, not Val Town's infrastructure.
