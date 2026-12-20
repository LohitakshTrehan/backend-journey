// The notes tools as an MCP server (Chapter 46), over stdio, written by hand: JSON-RPC 2.0 messages,
// one per line, read from stdin and written to stdout. Any MCP host (Claude Desktop, an IDE, the
// official SDK's client) can start it and use the same tools the agent uses, as one user.
//
//   DATABASE_URL=postgres://localhost/notes_dev NOTES_USER_EMAIL=you@example.com node mcp/server.mjs
//
// MCP_WRITES=1 adds the tools that change notes; without it the server only reads. The host decides
// whether to ask you before each call, so don't hand it writes it could make without asking.
// Logs go to stderr: anything on stdout that isn't a protocol message breaks the connection.
import { realpathSync } from 'node:fs';
import readline from 'node:readline';
import { TOOLS, checkArgs, toolNamed } from '../agent/tools.mjs';

// The protocol versions this server speaks, newest first.
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

export const ERRORS = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603 };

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

  // One message:
  // - Not an object (an array is a batch, which this protocol version no longer has), or without
  //   jsonrpc "2.0", or whose method isn't a string: error invalidRequest, with the message's id if it
  //   has a string or number one, else null. A message with no method but a result or an error is a
  //   response to a request of ours (this server sends none): null.
  // - A notification (a method and no id): no response, ever (null). notifications/initialized is how
  //   the client says it's ready; any other is ignored.
  // - initialize: answer { protocolVersion, capabilities: { tools: { listChanged: false } },
  //   serverInfo: { name, version } }, with protocolVersion the client's if it's one of
  //   PROTOCOL_VERSIONS, or else the newest of them; from then on the server is initialized.
  // - ping: an empty result, {}, at any time.
  // - Any other request before initialize: error invalidRequest, 'not initialized'.
  // - tools/list: { tools: toolbox.tools mapped through describeTool }.
  // - tools/call with params { name, arguments }: an unknown tool is error invalidParams, 'unknown tool:
  //   <name>'; arguments (default {}) that fail checkArgs are error invalidParams, the problems joined
  //   by '; '. Otherwise run it: toolbox.run(name, arguments). A result is { content: [{ type: 'text',
  //   text: <the result as JSON> }], structuredContent: <the result>, isError: false }; a tool's own
  //   error ({ ok: false }) is { content: [{ type: 'text', text: <the error> }], isError: true }, a
  //   result the model can read, not a protocol error. A thrown error is error internal.
  // - Any other method: error methodNotFound, 'method not found: <method>'.
  //
  // TODO (Step 5).
  async function handle(message) {
    const hasId = (m) => typeof m?.id === 'string' || typeof m?.id === 'number';
    if (message === null || typeof message !== 'object' || Array.isArray(message)) return fail(null, ERRORS.invalidRequest, 'invalid request');
    if (message.method === undefined && (Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))) return null;
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') return fail(hasId(message) ? message.id : null, ERRORS.invalidRequest, 'invalid request');
    if (!Object.hasOwn(message, 'id')) return null;
    const { id, method, params = {} } = message;
    if (method === 'initialize') {
      initialized = true;
      const asked = params?.protocolVersion;
      return reply(id, { protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name, version } });
    }
    if (method === 'ping') return reply(id, {});
    if (!initialized) return fail(id, ERRORS.invalidRequest, 'not initialized');
    if (method === 'tools/list') return reply(id, { tools: toolbox.tools.map(describeTool) });
    if (method === 'tools/call') {
      const tool = toolNamed(params?.name, toolbox.tools);
      if (!tool) return fail(id, ERRORS.invalidParams, `unknown tool: ${params?.name}`);
      const args = params.arguments ?? {};
      const problems = checkArgs(tool.parameters, args);
      if (problems.length) return fail(id, ERRORS.invalidParams, problems.join('; '));
      try {
        const outcome = await toolbox.run(tool.name, args);
        if (!outcome.ok) return reply(id, { content: [{ type: 'text', text: outcome.error }], isError: true });
        return reply(id, { content: [{ type: 'text', text: JSON.stringify(outcome.result) }], structuredContent: outcome.result, isError: false });
      } catch (err) {
        log(`tools/call ${tool.name} failed: ${err.stack}`);
        return fail(id, ERRORS.internal, 'internal error');
      }
    }
    return fail(id, ERRORS.methodNotFound, `method not found: ${method}`);
  }

  return { handle };
}

// Reads newline-delimited JSON from input and writes each response, one line, to output. A line that
// isn't JSON gets a parse error with id null. Messages are handled in the order they arrive.
export function serveStdio(server, { input = process.stdin, output = process.stdout } = {}) {
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let queue = Promise.resolve();
  lines.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: ERRORS.parse, message: 'parse error' } }) + '\n');
        return;
      }
      const response = await server.handle(message);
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
  const pools = [pool];
  try {
    const { rows: [user] } = await pool.query('SELECT id FROM users WHERE email = $1', [env.NOTES_USER_EMAIL ?? '']);
    if (!user) throw new Error('set NOTES_USER_EMAIL to the email of the user whose notes the tools use');
    const store = createPgStore(pool, { outbox: env.OUTBOX === 'true' });
    let search = simpleSearch(store);
    if (env.SEARCH_DATABASE_URL && env.VECTORS_DATABASE_URL) {
      const { createRetriever } = await import('../rag/retrieve.mjs');
      const { embedderFromEnv } = await import('../models/embeddings.mjs');
      const searchPool = new pg.Pool({ connectionString: env.SEARCH_DATABASE_URL });
      const vectorsPool = new pg.Pool({ connectionString: env.VECTORS_DATABASE_URL });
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
