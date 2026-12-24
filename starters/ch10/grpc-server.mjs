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

  // TODO: the three methods. Each starts with signedIn(call) and answers with toMessage(note).
  //   CreateNote: call.request.note holds title, body and tags. Check them like POST /notes does,
  //     answering INVALID_ARGUMENT for a bad one, then store.create(...) for the signed-in user.
  //   GetNote: call.request.name is "notes/{id}"; idFrom() gives the id. Admins may read anyone's note,
  //     like GET /notes/:id. No note: NOT_FOUND, whether it's missing or someone else's.
  //   ListNotes: page_size (0 means 20, above 100 counts as 100, negative is INVALID_ARGUMENT) and
  //     page_token map onto store.listPage's limit and cursor. Answer { notes, next_page_token },
  //     with '' on the last page.
  const server = new grpc.Server();
  server.addService(Notes.service, {
    CreateNote: unary(async () => { throw grpcError(grpc.status.UNIMPLEMENTED, 'CreateNote is not implemented yet'); }, log),
    GetNote: unary(async () => { throw grpcError(grpc.status.UNIMPLEMENTED, 'GetNote is not implemented yet'); }, log),
    ListNotes: unary(async () => { throw grpcError(grpc.status.UNIMPLEMENTED, 'ListNotes is not implemented yet'); }, log),
  });
  return server;
}

// Binds the server to host:port (port 0 picks a free one) and resolves with the port it got.
export function startGrpcServer(server, { port, host = '127.0.0.1' }) {
  return new Promise((resolve, reject) => {
    server.bindAsync(`${host}:${port}`, grpc.ServerCredentials.createInsecure(), (err, boundPort) => (err ? reject(err) : resolve(boundPort)));
  });
}
