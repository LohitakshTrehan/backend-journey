// What a browser does to upload a file (Chapter 36), written for Node so the tests can drive it.
// Complete. It starts the upload, PUTs the parts straight to the store, a few at a time, each retried
// a few times, then asks the app to finish. resumeUpload picks up an upload that was cut off.

async function call(api, headers, method, path, body) {
  const res = await fetch(`${api}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`${method} ${path}: ${res.status} ${json.error?.message ?? ''}`), { status: res.status, code: json.error?.code, body: json });
  return json;
}

// PUTs the given parts of data, at most concurrency at a time. A part that fails is tried again, up to
// retries times. onPart(partNumber) runs after each part the store accepts.
export async function putParts({ data, partSize, parts, concurrency = 3, retries = 3, onPart = () => {} }) {
  const queue = [...parts];
  async function worker() {
    while (queue.length > 0) {
      const { partNumber, url } = queue.shift();
      const body = data.subarray((partNumber - 1) * partSize, Math.min(partNumber * partSize, data.length));
      for (let attempt = 1; ; attempt++) {
        const res = await fetch(url, { method: 'PUT', body }).catch((err) => ({ ok: false, status: 0, text: async () => err.message }));
        if (res.ok) break;
        if (attempt > retries) throw new Error(`part ${partNumber}: ${res.status} ${await res.text()}`);
      }
      await onPart(partNumber);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, parts.length) }, worker));
}

// Uploads data as a new attachment of noteId and finishes it. Returns { attachmentId, status }.
// stopAfter, for tests, stops after that many parts, as a closed laptop would.
export async function uploadFile({ api, headers = {}, noteId, data, filename, contentType, concurrency, stopAfter = Infinity }) {
  const plan = await call(api, headers, 'POST', `/notes/${noteId}/attachments`, { filename, contentType, size: data.length });
  let sent = 0;
  const parts = plan.parts.slice(0, stopAfter);
  await putParts({ data, partSize: plan.partSize, parts, concurrency, onPart: () => { sent += 1; } });
  if (sent < plan.partCount) return { attachmentId: plan.attachmentId, status: 'uploading' };
  return call(api, headers, 'POST', `/attachments/${plan.attachmentId}/complete`);
}

// Asks which parts the store has, sends the rest, and finishes the upload. If the upload is gone (the
// store dropped it, or the hourly sweep expired it after a day), it throws with status 410 and code
// upload_gone: start again with uploadFile, which needs the note, the file's name and its type, which
// the caller has and this function doesn't.
export async function resumeUpload({ api, headers = {}, attachmentId, data, concurrency }) {
  const status = await call(api, headers, 'GET', `/attachments/${attachmentId}/upload`);
  await putParts({ data, partSize: status.partSize, parts: status.missing, concurrency });
  return call(api, headers, 'POST', `/attachments/${attachmentId}/complete`);
}
