// The notes tools as an MCP server (Chapter 46), over stdio, written by hand: JSON-RPC 2.0 messages,
// one per line, read from stdin and written to stdout. Any MCP host (Claude Desktop, an IDE, the
// official SDKs' clients) can start it and use the same tools the agent uses, as one user, whether the
// host speaks MCP's current revision or one of the two before it.
//
//   DATABASE_URL=postgres://localhost/notes_dev NOTES_USER_EMAIL=you@example.com node mcp/server.mjs
//
// MCP_WRITES=1 adds the tools that change notes; without it the server only reads. The host decides
// whether to ask you before each call, so don't hand it writes it could make without asking.
// Logs go to stderr: anything on stdout that isn't a protocol message breaks the connection.
import { realpathSync } from 'node:fs';
import readline from 'node:readline';
import { TOOLS, toolNamed } from '../agent/tools.mjs';

// The protocol revisions this server speaks. MCP changed shape in revision 2026-07-28: before it, a
// client opened a session with an initialize handshake ("legacy" revisions); from it on, there's no
// handshake, and every request carries its revision in _meta ("modern" revisions). A server that
// speaks both, as this one does, is "dual-era": older hosts and newer ones can both use it.
export const MODERN_VERSIONS = ['2026-07-28'];
// 2025-03-26 isn't listed: it required servers to accept batches (an array of messages), which this
// server refuses, and 2025-06-18 removed them.
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18'];
export const PROTOCOL_VERSIONS = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];

// The _meta keys a modern request (version and capabilities, both required) and result carry.
export const META = { version: 'io.modelcontextprotocol/protocolVersion', capabilities: 'io.modelcontextprotocol/clientCapabilities', serverInfo: 'io.modelcontextprotocol/serverInfo' };

// The current revision lets a client cache list results: for how long, and whether a cached copy may be
// shared with other users. This server's tools can't change while it runs, and it serves one user.
export const CACHE = { ttlMs: 3_600_000, cacheScope: 'private' };

export const ERRORS = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603, unsupportedVersion: -32022 };

// How a tool looks to an MCP client: its name, a title, its description, its input schema, and hints
// about what it does (a host may ask the user before a call that isn't read-only).
export function describeTool(tool) {
  return {
    name: tool.name,
    title: tool.name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    description: tool.description,
    inputSchema: tool.parameters,
    annotations: { readOnlyHint: !tool.write, destructiveHint: tool.write && tool.name !== 'create_note', idempotentHint: !tool.write || tool.name !== 'create_note', openWorldHint: false },
  };
}

// A server for one user's toolbox (agent/tools.mjs's createToolbox). handle(message) takes one parsed
// message and resolves to the response to send, or null when there's none to send.
export function createMcpServer({ toolbox, name = 'notes', version = '1.0.0', log = () => {} }) {
  let initialized = false;
  const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  // The tools' own two methods, the same in both eras. Resolves to [result] or [null, code, message].
  async function tools(method, params) {
    if (method === 'tools/list') return [{ tools: toolbox.tools.map(describeTool) }];
    const tool = toolNamed(params?.name, toolbox.tools);
    if (!tool) return [null, ERRORS.invalidParams, `unknown tool: ${params?.name}`];
    const args = params.arguments ?? {};
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return [null, ERRORS.invalidParams, 'arguments must be an object'];
    try {
      const outcome = await toolbox.run(tool.name, args);
      if (!outcome.ok) return [{ content: [{ type: 'text', text: outcome.error }], isError: true }];
      return [{ content: [{ type: 'text', text: JSON.stringify(outcome.result) }], structuredContent: outcome.result, isError: false }];
    } catch (err) {
      log(`tools/call ${tool.name} failed: ${err.stack}`);
      return [null, ERRORS.internal, 'internal error'];
    }
  }

  // One message:
  // - Not an object (an array is a batch, which no revision this server speaks allows), or without
  //   jsonrpc "2.0", or whose method isn't a string, or whose id is there but isn't a string or a number
  //   (MCP forbids null): error invalidRequest, 'invalid request', with the message's id if it's a
  //   string or a number, else null. A message with no method but a result or an error is a response
  //   to a request of ours (this server sends none): null.
  // - A request whose params are there but aren't an object (MCP's params are always named, never a
  //   list): error invalidParams, 'params must be an object'.
  // - A notification (a method and no id): no response, ever (null). notifications/initialized is how
  //   a legacy client says it's ready; any other is ignored.
  // - A modern request: its params._meta names a revision under META.version (other _meta keys, such as
  //   a legacy client's progressToken, don't make a request modern), or its method is server/discover,
  //   which only modern revisions have. A revision not in MODERN_VERSIONS is error
  //   unsupportedVersion, 'Unsupported protocol version', with data { supported: PROTOCOL_VERSIONS,
  //   requested }. A META.version that isn't a string (or isn't there), or then a META.capabilities that
  //   isn't an object, is error invalidParams, 'params._meta must have <that key>': both are required
  //   on every request. Otherwise, with no handshake needed: server/discover answers
  //   { supportedVersions: PROTOCOL_VERSIONS, capabilities: { tools: {} }, ...CACHE }; tools/list and
  //   tools/call answer as below, and tools/list's result has CACHE's ttlMs and cacheScope too;
  //   anything else (initialize and ping included: the revision removed them) is methodNotFound.
  //   Every modern result, isError ones included, also has resultType 'complete', and _meta with
  //   META.serverInfo: { name, version }.
  // - A legacy request (no revision in _meta): initialize answers { protocolVersion,
  //   capabilities: { tools: { listChanged: false } }, serverInfo: { name, version } }, with
  //   protocolVersion the client's if it's one of LEGACY_VERSIONS, or else the newest of them; from
  //   then on the server is initialized. ping answers {} at any time. Any other request before
  //   initialize: error invalidRequest, 'not initialized'. Then tools/list and tools/call answer as
  //   below, with no resultType or CACHE; anything else is methodNotFound.
  // - tools/list: { tools: toolbox.tools mapped through describeTool }. tools/call with params
  //   { name, arguments }: an unknown tool is error invalidParams, 'unknown tool: <name>', and
  //   arguments (default {}) that aren't an object are error invalidParams, 'arguments must be an
  //   object': both are protocol errors, a request the server can't act on. Otherwise
  //   toolbox.run(name, arguments): a result is { content: [{ type: 'text', text: <the result as
  //   JSON> }], structuredContent: <the result>, isError: false }; a tool's own error ({ ok: false },
  //   arguments that fail the tool's schema included) is { content: [{ type: 'text', text: <the error>
  //   }], isError: true }, a result the model can read and correct, not a protocol error. A thrown
  //   error is error internal, 'internal error'.
  // - methodNotFound's message is 'method not found: <method>'.
  //
  // TODO (Step 5).
  async function handle(message) {
    const hasId = (m) => typeof m?.id === 'string' || typeof m?.id === 'number';
    if (message === null || typeof message !== 'object' || Array.isArray(message)) return fail(null, ERRORS.invalidRequest, 'invalid request');
    if (message.method === undefined && (Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))) return null;
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') return fail(hasId(message) ? message.id : null, ERRORS.invalidRequest, 'invalid request');
    if (!Object.hasOwn(message, 'id')) return null;
    if (!hasId(message)) return fail(null, ERRORS.invalidRequest, 'invalid request');
    if (Object.hasOwn(message, 'params') && (message.params === null || typeof message.params !== 'object' || Array.isArray(message.params))) return fail(message.id, ERRORS.invalidParams, 'params must be an object');
    const { id, method, params = {} } = message;
    const notFound = () => fail(id, ERRORS.methodNotFound, `method not found: ${method}`);
    const discover = { supportedVersions: PROTOCOL_VERSIONS, capabilities: { tools: {} }, ...CACHE };
    const requested = params?._meta?.[META.version];
    if (requested !== undefined || method === 'server/discover') {
      const required = (key) => fail(id, ERRORS.invalidParams, `params._meta must have ${key}`);
      if (typeof requested !== 'string') return required(META.version);
      if (!MODERN_VERSIONS.includes(requested)) {
        return { jsonrpc: '2.0', id, error: { code: ERRORS.unsupportedVersion, message: 'Unsupported protocol version', data: { supported: PROTOCOL_VERSIONS, requested } } };
      }
      const capabilities = params._meta[META.capabilities];
      if (typeof capabilities !== 'object' || capabilities === null || Array.isArray(capabilities)) return required(META.capabilities);
      const modern = (result) => reply(id, { resultType: 'complete', ...result, _meta: { [META.serverInfo]: { name, version } } });
      if (method === 'server/discover') return modern(discover);
      if (method !== 'tools/list' && method !== 'tools/call') return notFound();
      const [result, code, text] = await tools(method, params);
      if (!result) return fail(id, code, text);
      return modern(method === 'tools/list' ? { ...result, ...CACHE } : result);
    }
    if (method === 'initialize') {
      initialized = true;
      const asked = params?.protocolVersion;
      return reply(id, { protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name, version } });
    }
    if (method === 'ping') return reply(id, {});
    if (!initialized) return fail(id, ERRORS.invalidRequest, 'not initialized');
    if (method !== 'tools/list' && method !== 'tools/call') return notFound();
    const [result, code, text] = await tools(method, params);
    return result ? reply(id, result) : fail(id, code, text);
  }

  return { handle };
}

// Reads newline-delimited JSON from input and writes each response, one line, to output. A line that
// isn't JSON gets a parse error with id null. Messages are handled in the order they arrive, except
// notifications/cancelled, which acts at once: a request still waiting its turn is dropped, with no
// response, as the specification asks. One already running can't be stopped.
export function serveStdio(server, { input = process.stdin, output = process.stdout } = {}) {
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let queue = Promise.resolve();
  const waiting = new Map(); // a queued request's id -> its message
  const cancelled = new WeakSet(); // the queued messages a client no longer wants answered
  lines.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    let parsed = true;
    try {
      message = JSON.parse(line);
    } catch {
      parsed = false;
    }
    if (message?.method === 'notifications/cancelled') {
      const queued = waiting.get(message.params?.requestId);
      if (queued) cancelled.add(queued);
      return;
    }
    const isRequest = typeof message?.method === 'string' && (typeof message.id === 'string' || typeof message.id === 'number');
    if (isRequest) waiting.set(message.id, message);
    queue = queue.then(async () => {
      if (!parsed) {
        output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: ERRORS.parse, message: 'parse error' } }) + '\n');
        return;
      }
      if (isRequest) {
        if (waiting.get(message.id) === message) waiting.delete(message.id);
        if (cancelled.has(message)) return;
      }
      let response;
      try {
        response = await server.handle(message);
      } catch {
        // handle shouldn't throw; if it does, the request still gets an answer, and the server lives on.
        const id = typeof message?.id === 'string' || typeof message?.id === 'number' ? message.id : null;
        if (message?.method !== undefined && id === null && !Object.hasOwn(message ?? {}, 'id')) return;
        response = { jsonrpc: '2.0', id, error: { code: ERRORS.internal, message: 'internal error' } };
      }
      if (response) output.write(JSON.stringify(response) + '\n');
    });
  });
  return new Promise((resolve) => lines.on('close', () => queue.then(resolve)));
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { default: pg } = await import('pg');
  const { createPgStore } = await import('../store-pg.mjs');
  const { createToolbox, simpleSearch } = await import('../agent/tools.mjs');
  const env = process.env;
  const log = (line) => process.stderr.write(`${line}\n`);
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
  pool.on('error', (err) => log(`idle database client failed: ${err.message}`)); // or it crashes the process
  const pools = [pool];
  try {
    const { rows: [user] } = await pool.query('SELECT id FROM users WHERE email = $1', [env.NOTES_USER_EMAIL ?? '']);
    if (!user) throw new Error('set NOTES_USER_EMAIL to the email of the user whose notes the tools use');
    const store = createPgStore(pool, { outbox: env.OUTBOX === 'true' });
    let search = simpleSearch(store);
    if (env.SEARCH_DATABASE_URL && env.VECTORS_DATABASE_URL) {
      const { createRetriever } = await import('../rag/retrieve.mjs');
      const { embedderFromEnv } = await import('../models/embeddings.mjs');
      const { retrievalPools } = await import('../rag/env.mjs');
      const { searchPool, vectorsPool } = retrievalPools(env, { log });
      pools.push(searchPool, vectorsPool);
      search = createRetriever({ searchPool, vectorsPool, embedder: embedderFromEnv(env), store });
    }
    const tools = env.MCP_WRITES === '1' ? TOOLS : TOOLS.filter((t) => !t.write);
    const toolbox = createToolbox({ store, search, ownerId: user.id, tools });
    log(`notes MCP server: ${tools.length} tools for ${env.NOTES_USER_EMAIL}${env.MCP_WRITES === '1' ? '' : ' (read only)'}`);
    await serveStdio(createMcpServer({ toolbox, log }));
  } catch (err) {
    log(err.message);
    process.exitCode = 1;
  } finally {
    await Promise.all(pools.map((p) => p.end()));
  }
}
