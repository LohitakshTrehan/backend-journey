import dns from 'node:dns/promises';
import { checkUrl } from './security.mjs';
import { PermanentError } from './queue.mjs';

// Fetches a page and returns { url, title }. It runs Chapter 7's URL check again, because a DNS
// answer can change between the moment a job is queued and the moment it runs.
// Failures that a retry can't fix are PermanentErrors; anything else will be retried.
export async function fetchTitle(input) {
  let url;
  let lookupFailed = false;
  const lookup = (host) => dns.lookup(host, { all: true }).catch((err) => { lookupFailed = true; throw err; });
  try {
    ({ url } = await checkUrl(input, { lookup }));
  } catch (err) {
    // The name resolved when the job was queued, so a lookup that fails now is probably DNS trouble: retry it.
    throw lookupFailed ? new Error("Looking up the page's address failed") : new PermanentError(err.message);
  }
  const page = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
  if (!page.ok) {
    const retryable = page.status >= 500 || page.status === 408 || page.status === 429;
    throw retryable ? new Error(`The page answered ${page.status}`) : new PermanentError(`The page answered ${page.status}`);
  }
  // Reads at most about 1 MB, counted after decompression: leaving the loop closes the connection.
  const decoder = new TextDecoder();
  let html = '';
  for await (const chunk of page.body ?? []) {
    html += decoder.decode(chunk, { stream: true });
    if (html.length >= 1_000_000) break;
  }
  const title = (/<title[^<>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim().slice(0, 200) || url.hostname;
  return { url, title };
}

// The worker's handlers, one per job type. Each gets { id, type, payload, ownerId, attempt }.
export function createJobHandlers({ store, fetchPage = fetchTitle }) {
  return {
    // TODO: import({ id, payload, ownerId }) saves the page at payload.url as a note:
    //   - If store.get finds a note with the job's own id already, an earlier run made it, and its worker
    //     died before the ack. Return { noteId: id } without fetching: the page may be gone by now.
    //   - Get { url, title } from fetchPage(payload.url).
    //   - Create the note with id: the job's own id, title, body: the URL as a string, tags: ['imported'],
    //     and ownerId. Reusing the job's id is what makes this safe to run twice: when two workers run
    //     it at once, one gets an error with code 'already_exists', which means the work is already done.
    //   - Return { noteId: id }.
    async import(job) {
      throw new Error('not implemented');
    },
  };
}
