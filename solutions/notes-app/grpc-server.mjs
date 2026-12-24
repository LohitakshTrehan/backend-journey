import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import { fileURLToPath } from 'node:url';

// Loads notes.proto at runtime. keepCase keeps field names as written (page_size, not pageSize).
const definition = protoLoader.loadSync(fileURLToPath(new URL('./notes.proto', import.meta.url)), { keepCase: true, longs: String, defaults: true });
export const { Notes } = grpc.loadPackageDefinition(definition).notes.v1; // clients are made from this too

// Throw one of these from a handler to answer with that status: grpcError(grpc.status.NOT_FOUND, '...').
export const grpcError = (code, message) => Object.assign(new Error(message), { grpcCode: code });

const toTimestamp = (iso) => {
  const ms = Date.parse(iso);
  return { seconds: String(Math.floor(ms / 1000)), nanos: (ms % 1000) * 1_000_000 };
};
// A note from the store, as a Note message.
const toMessage = (note) => ({
  name: `notes/${note.id}`,
  title: note.title,
  body: note.body,
  tags: note.tags ?? [],
  create_time: toTimestamp(note.createdAt),
  update_time: toTimestamp(note.updatedAt),
});

// HTTP statuses from code below (such as the store's already_exists) as gRPC codes, per google/rpc/code.proto.
const FROM_HTTP = { 400: grpc.status.INVALID_ARGUMENT, 401: grpc.status.UNAUTHENTICATED, 403: grpc.status.PERMISSION_DENIED, 404: grpc.status.NOT_FOUND, 409: grpc.status.ALREADY_EXISTS, 429: grpc.status.RESOURCE_EXHAUSTED };

// Turns an async function into a gRPC handler. A grpcError becomes its status, and a 4xx error from
// below (such as invalid_cursor) becomes the matching code. Anything else is INTERNAL with no
// details, like app.mjs's 500: internals never leak.
function unary(handler, log) {
  return (call, callback) => {
    handler(call).then(
      (reply) => callback(null, reply),
      (err) => {
        if (err.grpcCode !== undefined) return callback({ code: err.grpcCode, details: err.message });
        if (err.code === '22021') return callback({ code: grpc.status.INVALID_ARGUMENT, details: "Text can't hold a NUL character" }); // as app.mjs does
        if (err.status >= 400 && err.status < 500) return callback({ code: FROM_HTTP[err.status] ?? grpc.status.INVALID_ARGUMENT, details: err.message });
        log(err.stack);
        callback({ code: grpc.status.INTERNAL, details: 'internal error' });
      },
    );
  };
}

// authenticate(token) returns the user a session token belongs to, or null.
export function createGrpcServer({ store, authenticate, log = console.log }) {
  // The caller's session token travels in metadata, as "authorization: Bearer <token>".
  async function signedIn(call) {
    const header = call.metadata.get('authorization')[0];
    const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
    const user = token ? await authenticate(token) : null;
    if (!user) throw grpcError(grpc.status.UNAUTHENTICATED, 'Sign in first');
    return user;
  }
  const idFrom = (name) => {
    const match = /^notes\/([0-9a-f-]{36})$/i.exec(name);
    if (!match) throw grpcError(grpc.status.INVALID_ARGUMENT, 'name must look like notes/{id}');
    return match[1];
  };

  const server = new grpc.Server();
  server.addService(Notes.service, {
    CreateNote: unary(async (call) => {
      const user = await signedIn(call);
      const { title = '', body = '', tags = [] } = call.request.note ?? {};
      if (title.trim().length < 1 || title.trim().length > 200) throw grpcError(grpc.status.INVALID_ARGUMENT, 'note.title must be 1 to 200 characters');
      if (body.length > 10_000) throw grpcError(grpc.status.INVALID_ARGUMENT, 'note.body must be at most 10,000 characters');
      if (tags.length > 10 || tags.some((t) => t.trim().length < 1 || t.trim().length > 30)) throw grpcError(grpc.status.INVALID_ARGUMENT, 'note.tags: at most 10, each 1 to 30 characters');
      const note = await store.create({ title: title.trim(), body, tags: tags.map((t) => t.trim().toLowerCase()), ownerId: user.id });
      return toMessage(note);
    }, log),
    GetNote: unary(async (call) => {
      const user = await signedIn(call);
      const note = await store.get(idFrom(call.request.name), user.role === 'admin' ? { allOwners: true } : { ownerId: user.id });
      if (!note) throw grpcError(grpc.status.NOT_FOUND, `${call.request.name} not found`);
      return toMessage(note);
    }, log),
    ListNotes: unary(async (call) => {
      const user = await signedIn(call);
      const { page_size: size, page_token: token } = call.request;
      if (size < 0) throw grpcError(grpc.status.INVALID_ARGUMENT, 'page_size must not be negative');
      const page = await store.listPage({ limit: Math.min(size || 20, 100), cursor: token || undefined, ownerId: user.id });
      return { notes: page.notes.map(toMessage), next_page_token: page.nextCursor ?? '' };
    }, log),
  });
  return server;
}

// Binds the server to host:port (port 0 picks a free one) and resolves with the port it got.
export function startGrpcServer(server, { port, host = '127.0.0.1' }) {
  return new Promise((resolve, reject) => {
    server.bindAsync(`${host}:${port}`, grpc.ServerCredentials.createInsecure(), (err, boundPort) => (err ? reject(err) : resolve(boundPort)));
  });
}
