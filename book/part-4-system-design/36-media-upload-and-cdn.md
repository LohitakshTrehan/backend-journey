# 36 · Media upload and CDN: presigned uploads, thumbnails and a caching edge

Big files should never pass through your app servers: the app signs, and the bytes go straight to an object store, then out through a cache near the reader. You'll add attachments to the notes app: resumable uploads straight to an S3-compatible store, a worker that checks each image and makes thumbnails, and an nginx edge that serves them from its cache to anyone holding a signed URL.

## You already know the other end

Every upload widget and every image on a page you've built had a server side:

| On the frontend | On the server |
| --- | --- |
| `fetch(url, { method: 'PUT', body: file.slice(start, end) })` | A presigned multipart upload: the app signs one URL per part, and the browser sends the parts straight to the store |
| A progress bar, and "retry" after the Wi-Fi drops | Parts sent a few at a time, each retried, and an upload that resumes by asking the store which parts it has |
| `<img srcset="a-320.webp 320w, a-1280.webp 1280w">` | Thumbnails at fixed widths, made by a worker after the upload |
| `main.3f9c2a.js`, with `Cache-Control: immutable` | Objects named by the hash of their bytes, so a name always means the same bytes |
| `X-Cache: HIT` in the Network panel | An edge server's cache, in front of the store |
| `<input accept="image/png">` | A claim the server checks against the file's actual bytes |
| A shared Drive link that stops working | A signed URL that expires |

## Where the bytes go

An attachment's bytes travel a path the app server never sees:

1. The browser asks the app to start an upload: name, type and size. The app checks them, and starts a *multipart upload* in the store: one sent in parts, which the store joins at the end. It answers with one *presigned URL* per part, a URL that carries the app's signature, so the store accepts it from a browser with no account there.
2. The browser PUTs each part to its URL, straight to the store, three at a time.
3. The browser asks the app to complete. The app checks that the store has every part, completes the upload, and writes an `attachment.uploaded` event to the outbox in the same transaction as the status change.
4. The thumbnail worker hears the event, reads the original from the store, checks it, and writes thumbnails back.
5. A reader's page gets signed URLs from the app, and fetches the images through the edge, which keeps a copy.

![The bytes go straight to the store; the app only signs and checks](../images/ch36-media.png)

## Object storage

An object store keeps *objects*: a key, such as `originals/3f1c…`, its bytes, and a little metadata such as the content type. Objects live in *buckets*, named containers with rules of their own, and no relation to Chapter 27's token bucket. The lab's bucket is called `attachments`. There are no folders, only keys that look like paths, and no partial writes: a PUT replaces the whole object. Amazon S3, Google Cloud Storage and Azure Blob Storage are the big ones. SeaweedFS, which the lab runs in Docker, speaks S3's API, as do Google Cloud Storage's XML API and many other stores, so the same code runs against them; Azure Blob Storage has its own API. Underneath, a store spreads objects across many machines and keeps each one safe with copies or *erasure codes*. SeaweedFS's cuts data into 10 pieces and computes 4 more from them, and any 10 of the 14 give it all back. Losing 4 pieces loses nothing, for 1.4 times the storage, where three full copies take 3 times and survive losing 2 (Ref: DDIA: chapter 10 page 397-398).

Three places to keep a file, compared:

|  | In Postgres (`bytea`) | On the app server's disk | In an object store |
| --- | --- | --- | --- |
| Example | A `bytea` column, `data`, in a `files` table | `fs.writeFile('/uploads/' + id, data)` | `PUT /attachments/originals/<id>` |
| Pros | One transaction with the rest of the data; one backup | Simple, fast | Cheap per gigabyte, built for big files, durable across machines, readable straight from a CDN |
| Cons | Big rows bloat the database, its backups and its replicas; every read passes through it | Lost with the server; a second copy of the app doesn't see it | One more system; no transaction with your database, so you need an order of writes that survives a crash |

The last con shapes the lab. It starts the store's upload, then records the row as `uploading`; the bytes follow; only when the store holds the whole object does the row become `uploaded`. A crash at any point leaves at worst an unfinished upload to clean up, never an `uploaded` row whose object is missing. If the app stops after the store has joined the parts but before its own commit, the next completion finds the object and finishes the row, and so does the hourly sweep once the upload is a day old.

## Uploading a big file

Three ways to get a 50 MB video from a browser into the store:

**Through the app server.** Example: a `multipart/form-data` POST to `/upload`, which the app streams on to the store.

- Pros: one request, and the app sees every byte, so it can check them as they pass.
- Cons: every upload holds an app connection, and its memory or disk, for as long as the user's network takes: minutes on a phone. The app's capacity is now its bandwidth. A dropped connection starts the file again.

**One presigned PUT.** Example: the app signs one URL; the browser PUTs the whole file to the store.

- Pros: the app never touches the bytes, and it's one request. S3 takes up to 5 GiB this way.
- Cons: a failure at 95% sends the whole file again, and one connection can't fill a fast link over a long distance. TCP lets only so much unacknowledged data be on its way at once (Chapter 2's congestion window), so each round trip carries at most that much.

**A presigned multipart upload,** the lab's choice. The file goes up in parts: S3 allows 1 to 10,000 parts, each of 5 MiB to 5 GiB except the last, which can be smaller. The store keeps each part as it arrives, and the app's completion joins them into one object.

- Example: an 11 MiB file is three parts, of 5, 5 and 1 MiB, sent three at a time.
- Pros: parts go in parallel, a failed part is sent again alone, and an upload cut off can resume hours later, until it's a day old and the sweep aborts it.
- Cons: three kinds of request instead of one, and parts that nobody completes still take space, until something deletes them.

A *presigned URL* lets the browser do one thing the app could do, without ever holding the app's credentials. The app signs, with its secret key, the method, the bucket and key, the query (for a part: the upload's id and the part's number) and an expiry. The store recomputes the signature with the same key and refuses the request if anything differs, or if the time is past. S3 allows up to 7 days; the lab signs part URLs for an hour. For a part, the lab also signs its size, the `Content-Length` header, so the store refuses a body of any other size: without it, a client could park up to 5 GiB in a part meant for 5 MiB until something aborts the upload.

The part size is arithmetic. `planParts` picks the smallest whole number of MiB, and at least 5, that fits the file into 10,000 parts: 100 MiB is 20 parts of 5 MiB, and 60 GiB needs 7 MiB parts. And 10,000 parts of 5 GiB, 48.8 TiB, is S3's largest object.

A trap waits in the SDK. Since version 3.729, released in January 2025, AWS's JavaScript SDK adds a checksum to every request it can, by default. When the app signs a part's URL, it has no bytes yet, so the checksum in the URL is an empty body's. The bytes that arrive have another checksum, and the store refuses every part with `BadDigest`. The lab's client sets `requestChecksumCalculation: 'WHEN_REQUIRED'`, which asks for checksums only where an operation requires one.

## Resuming, finishing and cleaning up

The store remembers every part it has received, until the upload is completed or aborted. So resuming is a question to the store, not to the client's memory: `uploadStatus` lists the parts, a page of 1,000 at a time, keeps those of the right size, and signs fresh URLs for the rest. `completeUpload` lists them again, refuses with the missing part numbers if any are still missing or the wrong size, and completes with the ETags the store listed. A part's *ETag* is an identifier the store gives the bytes it received, and S3's completion must name every part with its own. Amazon's guide, in this week's reading, says to keep your own list of them, and to use the store's only to check. The lab breaks that rule on purpose, so that a client that remembers only the attachment's id can still finish. The price: it checks each part's size, so other bytes of the same size would pass unnoticed. The browser never reads a response header, which matters: a page can read a cross-origin response's `ETag` only if the bucket's CORS rules expose it.

Here is an upload whose connection drops after the first of its three parts. Press **Next** to follow it, and watch the thick arrows: none of them stops at the app.

![The browser remembers one id; the store remembers the parts](../images/ch36-resume-upload.png)

*[Click here to play with this interaction](../assets/ch36-resume-upload/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d2a24fb9-f0d1).*

Completing must be safe to repeat, since the client can't tell a lost answer from a failure. The lab returns a finished upload as it is. Otherwise it ends by asking the store for the object, whatever happened before. An object at the upload's size means finished, whoever joined its parts: an earlier completion whose database transaction never committed, say, or another one running right now. When the store says "no such upload", `uploadStatus` asks for the object too, so a client that resumes such an upload is told nothing is missing, and goes on to complete it. If the store has no such upload and no object at its size, the upload is gone: the bucket's own cleanup rule, described below, aborted it, say. So is one the hourly sweep below gave up on. Then both fail with `upload_gone`, which the routes answer with 410 Gone. A 500 would tell the client to try again later, which can never work; 410 says the upload is gone for good, so the client starts a new one.

The obvious way to complete safely is one transaction: lock the row, call the store, mark the row, commit. Don't hold a transaction while another system works. It keeps a database connection, and the app's pool has ten. When the store hangs, ten people finishing uploads hold all ten, and nobody can open a note, although notes have nothing to do with the store. So the lab calls the store first, with no connection. Then one short transaction marks the row uploaded, only if it's still `uploading`, and adds the event only if that changed the row. Two completions at once both get that far, and only the first adds an event. The store's client also gets time limits, 2 seconds to connect and 10 to answer, because the SDK's own default is to wait for ever.

Uploads that are started and never finished leave parts behind, and parts cost storage. Two cleanups, from both ends. `abortStaleUploads` aborts uploads the table says are over a day old, and completes one the store already finished; the thumbnail worker runs it every hour. It keeps an aborted upload's row, marked `expired`, rather than deleting it: a client that comes back to it days later is told it's gone (410), not that it never existed (404). The store answers "no such upload" both for one it finished and for one it dropped, so the sweep asks for the object with a HEAD. Only a HEAD that answers `NotFound` means the upload is gone; a store that fails to answer leaves the row for the next sweep. Deleting a note deletes its attachments' rows too, and leaves the store with an unfinished upload that no row names. So the sweep also lists the store's own unfinished uploads, and aborts those over a day old without a row. The other cleanup is the store's own. A *lifecycle rule* is a setting on a bucket that deletes or moves things by their age. `AbortIncompleteMultipartUpload` makes S3 drop any upload older than a set number of days, even when no worker runs. A real bucket should have both; Hard problem 5 adds the rule to the lab's.

## After the upload: checking and thumbnails

A browser sends `Content-Type: image/png` because the file's name ends in `.png`. That's a claim, not a fact. The worker reads the image with [sharp](https://sharp.pixelplumbing.com/), a Node library that decodes, resizes and writes images. sharp knows each format by its *magic number* (a PNG starts with `89 50 4E 47`). The worker rejects a file that isn't an image at all, is a different format from the one declared, or can't be decoded. Its option `failOn: 'error'` refuses a file that was cut short, and lets small mistakes in its header pass, such as the one a bug in [some Samsung phones](https://github.com/lovell/sharp/issues/1578) wrote into their photos. For a PDF it reads only the first five bytes, which must be `%PDF-`. Until the worker has checked a file, the app lists it without a URL. A browser that guesses the type of a mislabeled file can run it as HTML, so the edge sends `X-Content-Type-Options: nosniff` too.

Three ways to make the smaller copies:

- **In the upload request.** Example: the app receives the file, makes the thumbnails, and answers only once they're stored. Pros: thumbnails exist the moment the upload finishes. Cons: the request is slow, and with direct uploads the app doesn't have the bytes anyway.
- **In a background worker,** the lab's choice. Example: the app records the upload and adds an event; a worker hears it, makes the thumbnails and marks the attachment ready. Pros: uploads stay fast, and a failure is retried. Cons: for a second or two the image has no thumbnails, so the page shows a placeholder.
- **On demand at the edge,** as image CDNs such as imgix and Cloudinary do: `/media/<key>?w=320` is resized on its first request, then cached. Pros: any size, made only if someone asks. Cons: the first request for each size is slow, and the resizer must refuse sizes nobody should ask for, or anyone can make it work for free.

The worker hears of uploads through the outbox, not Chapter 9's job queue. The event is written in the same transaction as the `uploaded` status, so there's no moment when an upload is finished but its job is lost; enqueueing a job after the commit is a dual write, as Chapter 26 showed. Every earlier consumer of the events, from the history service to the search index, ignores a type it doesn't know. Chapter 35's reindex also counts only note events when it reads a note's version, because an upload writes its event without taking the note's row lock.

An event that fails is delivered again until it succeeds, so the worker must tell what may still succeed from what never will. A store that's down fails the event, and the next try may work. Bytes that don't decode, or an original that's gone from the store, stay that way: the worker marks the file rejected, with the reason, and the event is done.

Three details matter in the thumbnails. A phone stores a photo as the sensor saw it, and adds EXIF: a block of metadata with the time, the place and which way up to show it. sharp's output keeps no metadata unless asked, so without a fix the thumbnail comes out sideways. The worker calls `rotate()` first. With no angle, it reads that EXIF note and turns the pixels themselves. That loss of metadata is also a feature: the thumbnails don't carry the photo's GPS position, though the original still does. And WebP allows at most 16,383 pixels on a side, so the worker limits a thumbnail's height as well as its width. Without that, a full-page screenshot 1,280 pixels wide and 20,000 tall can't be written, and a good file is rejected.

An image's size on disk says little about its size in memory. A progressive JPEG, one stored as a rough picture and then finer passes over it, must be held whole while it's decoded. One of 4.7 MB, with 268 million pixels, took 3.3 GB in a test for this chapter, and sharp's default limit just lets it through. In a container with 1 GB of memory, Linux kills the worker in the middle. No `catch` runs, and the event is still pending. So the worker reads it again as soon as it restarts, dies again, and nobody's photo gets a thumbnail. Two things stop that:

- **A lower limit.** The worker refuses more than 50 million pixels, which took about 700 MB in the same test. A photo from a 48-megapixel phone fits, and one from a 200-megapixel phone doesn't: the limit is a choice, to set together with the worker's memory.
- **A count.** The row's `decodings` goes up by one just before a decoding, and back to 0 when it ends, well or badly. A file that finds three decodings that never ended is rejected. Reading and writing the store happen outside the count, so a store that's down never counts against a file.

## Naming objects

How an object is named decides how long anything can cache it. Three ways:

**A random id,** the lab's choice for originals: `originals/<attachment id>`.

- Pros: never reused, so a name always holds the same bytes.
- Cons: the same file uploaded twice is stored twice.

**The hash of the bytes,** the lab's choice for thumbnails: `thumbs/<SHA-256>.webp`.

- Pros: the same image always gets the same name, so it's stored once, and the name can be cached forever.
- Cons: the name is known only after the bytes are, and deleting a shared object needs a count of who still uses it.

**A name that's overwritten,** such as `avatars/ada.png`.

- Pros: a stable URL anyone can link to.
- Cons: every cache that holds the old bytes is now wrong, until it expires or you purge it from every edge.

That's the frontend's hashed bundle names again. A URL whose bytes can never change can carry `Cache-Control: public, max-age=31536000, immutable`, and nobody ever needs to invalidate it. Private media can't be `public`: the lab's edge answers with `private`, which lets the browser keep a copy and tells any shared cache in between not to. The edge itself is the app's own, and checks the signature on every request. So it follows its own setting instead, and keeps a copy for days, because a name never changes its bytes.

## The edge

Most of a page's wait is round trips, and a round trip can't beat the speed of light in fiber: the table in *High Performance Browser Networking* (HPBN) puts New York to Sydney at 160 ms there and back at best, before any server does anything. A content delivery network (CDN) keeps copies in hundreds of *edge* locations near users, so most requests travel a few milliseconds. HPBN's "Primer on Web Performance" shows why latency, not bandwidth, sets the speed of most pages. Earlier chapters left work here: Chapter 28's live event served one answer to everyone, Chapter 29's hottest short links belong at the edge, and Chapter 30's photos need a size for each screen. Chapter 25's worked example, too, said a CDN would carry most of its read bandwidth if the notes were public.

An edge server is a cache with a key, an origin to fill it from, and rules for how long a copy lives:

- **The key** says which requests share a copy. The lab keys on the object's path alone, without the query, so two signed URLs for one object share it. The edge must then send the origin nothing the key leaves out. The lab's edge drops the query before it forwards a request, or `?metadata=true` would get the store's JSON cached under the object's key, for everyone. Nor headers: the store adds CORS headers only to a request with an `Origin`, so the first reader's kind of request would decide, for 7 days, whether any page's script can read the object. The lab's edge drops the reader's headers too, and no script on another origin can. It forwards only reads, too: the store behind it would take a PUT or a DELETE without credentials.
- **The origin** is where a miss goes. The lab's is SeaweedFS's *filer*, the part that serves stored objects by path over plain HTTP. Unlike the S3 address the app uses, it asks for no credentials, so it's reachable only inside Docker's network. An origin anyone can reach lets anyone skip the edge's checks. On AWS, CloudFront, Amazon's CDN, signs its own requests to the bucket, and the bucket refuses everyone else's: that's *origin access control*.
- **The lifetime:** a name never changes its bytes, so the lab keeps a copy for 7 days, and ignores the origin's own `Cache-Control`. When the store is down, an older copy is still right, and `proxy_cache_use_stale` serves it.
- **Errors** get no `Cache-Control` at all. The app signs the same URL for a whole hour, so a browser told to keep a 502 for an hour would go on showing it after the store is back.
- **The stampede:** a popular object's first second brings many misses at once. `proxy_cache_lock` sends one of them to the origin and makes the others wait for its copy, which is Chapter 8's stampede guard at the edge. The lab lets them wait 60 seconds. nginx's default is 5, and then they all go to the origin, just when it's slow.

A big CDN adds layers the lab skips: a *shield* cache between the edges and the origin, so a miss in Sydney and one in Tokyo cost the origin one request, and consistent hashing to spread keys over each location's machines (Ref: DDIA: chapter 6 page 204).

## Private media at the edge

A CDN is built to serve the same bytes to everyone, and a note's photo is for its owner. Four ways to let the right people through:

**An unguessable public URL.** Example: `/media/thumbs/<64 hex digits>.webp`, served to anyone.

- Pros: the simplest, and fully cacheable.
- Cons: a leaked URL works forever, for anyone it reaches.

**A signed URL, checked at the edge,** the lab's choice. Example: `/media/thumbs/<hash>.webp?exp=1820000000&sig=...`. The edge recomputes the signature from the path, the expiry and a secret it shares with the app, and refuses a bad one with 403 and an old one with 410.

- Pros: the edge decides alone, in microseconds, and a leaked URL dies at its expiry.
- Cons: a URL can't be revoked before it expires, so keep expiries short; and every page load needs fresh URLs from the app.

**A signed cookie.** Example: CloudFront's signed cookies cover every URL under a path for a while.

- Pros: one signature for a whole gallery, and clean URLs.
- Cons: the app can set a cookie only for its own domain, so images on a separate domain, as the end of this section advises, never get it. And a cross-origin `fetch` sends cookies only with `credentials: 'include'`, and then the edge must name the page's origin in its CORS headers, not `*`.

**Ask the app on each request.** Example: nginx's `auth_request` calls the app before serving.

- Pros: revocation is instant.
- Cons: every image costs a request to the app, which is what the edge was meant to save.

Two details make signed URLs cache well. The signature isn't part of the cache key, so every signed URL for one object shares the edge's copy. And the lab rounds each expiry up to the next whole hour: every page load in the same hour gets the same URL, so the browser's own cache, which keys on the whole URL, can reuse its copy too.

Below are five requests for one thumbnail, the last two made with an old link. Start with **10:20** and pick each later time, to see what every stop holds and where the request ends. MISS and HIT are the edge's words for whether its cache had a copy.

![A new signature still finds the old copy](../images/ch36-signed-urls.png)

*[Click here to play with this interaction](../assets/ch36-signed-urls/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d2a24fb9-f0d1).*

nginx's `secure_link` module checks an MD5 of the expiry, the path and the secret. MD5 is a hash function from 1992 that nobody should pick today, because two inputs with the same hash are easy to make. It's what nginx offers without an extra module. Production CDNs use stronger signatures. Google Cloud CDN's is Chapter 34's HMAC, on the SHA-1 hash. CloudFront uses an RSA or ECDSA key pair, as Chapter 2's certificates do. The app signs with the private key and the edge holds only the public one, so a stolen edge configuration can't sign anything. With nginx, the app and the edge share one secret. Rotating it means accepting the old and the new one for as long as a URL can live: an hour, rounded up to a whole one, so up to two. nginx's `secure_link_md5` checks one expression, so the second secret needs a second check.

Serving what users upload has its own rules. Send `X-Content-Type-Options: nosniff`, so a browser never guesses that a file is HTML. Serve user content from a separate domain, as Google does from googleusercontent.com, so a file that runs a script can't read the app's cookies. Cookies ignore ports, so the lab's edge on `localhost:8095` doesn't isolate them from the app on `localhost`: production needs a separate [registrable domain](https://developer.mozilla.org/en-US/docs/Glossary/Registrable_domain), the part of a name you buy, such as `example.com`. A subdomain such as `media.example.com` isn't enough, because its pages can read and set cookies meant for all of `example.com`. And send `Content-Disposition: attachment` for files that should download rather than open. The lab's originals have it, with the name the file came with: the app gives the store that header when it starts the upload, and the store sends it back with the object. Without it, a file would be saved under its id. An `<img>` ignores the header, and thumbnails don't have it.

## Video, briefly

A video is served as many small files. A *transcoder*, a program that decodes a video and encodes it again, makes several *renditions* of it: the same video at different sizes and *bitrates*, the bits each second takes. It cuts each rendition into segments of a few seconds, and writes a playlist that lists them. A *master playlist* lists the renditions, and the player picks one for its network, segment by segment. The two common formats are HLS (HTTP Live Streaming) and DASH (Dynamic Adaptive Streaming over HTTP). Every segment is an immutable object behind the CDN, so a stream to a million viewers is a million cache hits for each segment. Hard problem 1 builds it with [ffmpeg](https://ffmpeg.org/), a free command-line transcoder, and plays it with [hls.js](https://hlsjs.video-dev.org/), a library for browsers that can't play HLS themselves.

## What the lab builds

The lab adds an `attachments/` module to the notes app, and a migration. `s3.mjs` (the store's client), `routes.mjs` (the API), `client.mjs` (what a browser does, in Node) and `worker.mjs` (the worker's process) are complete. You write, in `uploads.mjs`, `planParts`, `startUpload`, `uploadStatus` and `completeUpload`; in `thumbnails.mjs`, `makeThumbnails`; and in `signing.mjs`, `signMediaUrl`. `compose.media.yaml` runs SeaweedFS and the nginx edge, configured by the files in `deploy/`.

## Read alongside

**Core, this week:**

- **HPBN** chapter 10, [Primer on Web Performance](https://hpbn.co/primer-on-web-performance/), above all "More Bandwidth Doesn't Matter (Much)".
- **DDIA** chapter 10, "MapReduce and Distributed Filesystems", page 397-398, on distributed filesystems and object stores, and chapter 6, "Partitioning by Hash of Key", page 204, on consistent hashing for CDNs.
- **AlgoMaster** System Design: [Object Storage](https://algomaster.io/learn/system-design/object-storage) and [Content Delivery Network (CDN)](https://algomaster.io/learn/system-design/content-delivery-network-cdn). System Design Interviews: [Uploading and Serving Large Files](https://algomaster.io/learn/system-design-interviews/handling-large-files).
- **Jordan has no life** (YouTube): [What Are Object Stores Used For?](https://www.youtube.com/watch?v=0lO2zEHFoh4) and [Content Delivery Networks - You Need Them](https://www.youtube.com/watch?v=h5YK640kwXY).
- **Free:** Amazon's [multipart upload overview](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html), [its limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html) and [presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html). web.dev's [Prevent unnecessary network requests with the HTTP Cache](https://web.dev/articles/http-cache).

**Go deeper:**

- **AlgoMaster** System Design Interviews: [S3 for System Design Interviews](https://algomaster.io/learn/system-design-interviews/s3), [Design Object Storage (like S3)](https://algomaster.io/learn/system-design-interviews/design-object-storage), [Design a Content Delivery Network (CDN)](https://algomaster.io/learn/system-design-interviews/design-cdn), [Design Instagram](https://algomaster.io/learn/system-design-interviews/design-instagram), [Design YouTube](https://algomaster.io/learn/system-design-interviews/design-youtube) and [Design Google Drive](https://algomaster.io/learn/system-design-interviews/design-google-drive). Computer Networks: [CDNs and Edge Networks](https://algomaster.io/learn/computer-networks/cdns-and-edge) and [HTTP Caching in Browsers, Proxies, and CDNs](https://algomaster.io/learn/computer-networks/http-caching). API Design: [CDN and Edge Caching for APIs](https://algomaster.io/learn/api-design/cdn-and-edge-caching-for-apis). System Design: [Cache Stampede](https://algomaster.io/learn/system-design/cache-stampede).
- **Jordan has no life:** [Amazon S3 (Object Stores) - In Practice](https://www.youtube.com/watch?v=zplIwqWBhwg), [Design Dropbox/Google Drive](https://www.youtube.com/watch?v=Qi3Kzq_rlKQ), [DropBox Magic Pocket](https://www.youtube.com/watch?v=i_400CkR0lk) and [Netflix + YouTube](https://www.youtube.com/watch?v=43bB7oSn190).
- **Free:** nginx's [secure\_link](https://nginx.org/en/docs/http/ngx_http_secure_link_module.html) and [proxy](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) modules. Google Cloud CDN's [Use signed URLs](https://cloud.google.com/cdn/docs/using-signed-urls). MDN's [Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control) and [RFC 9111, HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111). AWS's [Data Integrity Protections for Amazon S3](https://docs.aws.amazon.com/sdkref/latest/guide/feature-dataintegrity.html), on the checksum default, and its [lifecycle rule for incomplete uploads](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpu-abort-incomplete-mpu-lifecycle-config.html). sharp's [constructor](https://sharp.pixelplumbing.com/api-constructor/) and [output](https://sharp.pixelplumbing.com/api-output/) options. Facebook's [Finding a Needle in Haystack](https://www.usenix.org/legacy/event/osdi10/tech/full_papers/Beaver.pdf), on storing billions of photos.

## Lab

The lab extends the notes app, from the end of Chapter 35. It adds the `attachments/` module, a migration, the media stack and the tests, and three packages:

```bash
cp -R starters/ch36/. notes-app/
cd notes-app
npm install @aws-sdk/client-s3@3.1193.0 @aws-sdk/s3-request-presigner@3.1193.0 sharp@0.35.6
docker compose -f compose.media.yaml up -d --wait
```

The starter has these files:

- `attachments/uploads.mjs`: `planParts`, `startUpload`, `uploadStatus` and `completeUpload`, which you write; the limits, `storedSize`, `expectedSize`, `partCountOf`, `presignParts`, `listParts`, `attachmentOf`, `contentDisposition` and `abortStaleUploads`, complete
- `attachments/thumbnails.mjs`: `makeThumbnails`, which you write; `readObject`, `countDecoding` and `consume`, complete
- `attachments/signing.mjs`: `signMediaUrl`, which you write
- `attachments/s3.mjs`, `routes.mjs`, `client.mjs` and `worker.mjs`, complete
- `migrations/006_attachments.sql`, `compose.media.yaml`, `deploy/seaweedfs-s3.json` and `deploy/nginx-edge.conf.template`, complete
- `test/ch36.test.mjs`: 12 tests

Two of the tests need nothing but Node. The other ten need the media stack, and one of them Redis for the worker. They run only with `MEDIA_TESTS=1`, as Chapter 13's Docker tests run only when asked, so `npm test` still passes without Docker. With it, all 12 fail at the start:

```bash
MEDIA_TESTS=1 node --test test/ch36.test.mjs
```

### Step 1: plan the parts, and mount the routes

Write `planParts` in `attachments/uploads.mjs`:

```js
// The part size and count for an upload of size bytes: the smallest whole number of MiB, and at least
// minPart, that fits the upload into maxParts parts. The last part holds the rest.
//
// TODO (Step 1).
export function planParts(size, { minPart = MIN_PART, maxParts = MAX_PARTS } = {}) {
  throw new Error('planParts: not written yet (Step 1)');
}
```

Then give `createApp` an `attachments` option, in `app.mjs`. Add it to the options, and mount it before the static files:

```js
export function createApp({ store, auth, log = console.log, allowedOrigins = [], queue = null, idempotency = null, telemetry = null, rateLimit = null, concurrency = null, attachments = null }) {
```

```js
  if (attachments) { // Chapter 36: /notes/:id/attachments is behind sign-in already; /attachments too
    app.use('/attachments', auth.requireUser);
    if (rateLimit?.requests) app.use('/attachments', rateLimit.requests);
    app.use(attachments);
  }
```

And in `server.mjs`, build it when the store is configured, and pass it to `createApp`:

```js
import { createS3 } from './attachments/s3.mjs';
import { attachmentsRouter } from './attachments/routes.mjs';
```

```js
// Chapter 36: attachments, when an object store is configured, with URLs signed for the edge.
let attachments = null;
if (process.env.S3_ENDPOINT) {
  const s3 = createS3();
  s3.ensureBucketInBackground({ log: (message) => logger.warn(message) }); // don't wait: the app runs without its store
  attachments = attachmentsRouter({ pool, s3, edge: { secret: process.env.EDGE_SECRET ?? 'dev-edge-secret', base: process.env.EDGE_URL ?? 'http://localhost:8095' } });
}
```

```bash
node --test --test-name-pattern=planParts test/ch36.test.mjs
```

### Step 2: start an upload

Write `startUpload`:

```js
// Starts an upload of one file to a note: checks it, starts a multipart upload in the store, records
// the attachment as uploading, and returns { attachmentId, partSize, partCount, parts: [{ partNumber,
// url }] }. Errors carry a code: not_found (no such note of this owner's), too_large,
// unsupported_type or bad_request. A filename is 1 to 200 characters, with no slash, backslash or
// control character (up to U+001F).
//
// TODO (Step 2): check the request in this order: filename, size, type, then the note. Plan the parts,
// create the multipart upload under originals/<a new id>, with the content type and
// contentDisposition(filename), insert the row with its upload id, and presign every part with
// presignParts, which signs each part for its size, so give it the size and the part size. If the
// insert fails, abort the upload and throw the insert's error, or not_found if that error's code is
// 23503: the note was deleted after you checked it.
export async function startUpload({ pool, s3, ownerId, noteId, filename, contentType, size, minPart = MIN_PART, expiresIn = URL_TTL }) {
  throw new Error('startUpload: not written yet (Step 2)');
}
```

```bash
MEDIA_TESTS=1 node --test --test-name-pattern='starting an upload' test/ch36.test.mjs
```

<details><summary>Hint 1: the order of the work</summary>

Check the filename, the size, the type, then the note, which must be the owner's:

```sql
SELECT 1 FROM notes WHERE id = $1 AND owner_id = $2
```

Throw errors with `fail(code, message)`, which `routes.mjs` turns into statuses. Then `planParts`, a new id from `randomUUID()`, and `CreateMultipartUploadCommand` with the key, `ContentType` and `ContentDisposition`. Insert the row with the upload id. If the insert throws, abort the upload, then throw `not_found` when `err.code` is `'23503'`, Postgres's code for a row that names a note that isn't there, and the error itself otherwise. Finish with `presignParts` for parts 1 to `partCount`.

</details>

### Step 3: resume and complete

Write `uploadStatus` and `completeUpload`:

```js
// Finishes an upload once the store has every part, each of the right size: completes the multipart
// upload with the parts the store lists, then, in one transaction, marks the attachment uploaded and
// adds an attachment.uploaded event to the outbox. Its payload is { attachmentId, key, contentType,
// size }, with size a number. Safe to call again, or twice at once: the first to change the row adds
// the one event, and a finished upload returns { attachmentId, status } as it is. Errors: not_found,
// incomplete (with missing: [part numbers]), or upload_gone (the sweep expired the upload, or the
// store dropped it and there's no object at its size).
//
// TODO (Step 3): read the row; throw upload_gone if the sweep expired it, and return it as it is if it's
// uploaded or later.
// Then the store's part. Borrow no client from the pool yet: a store that hangs would keep it. List the
// parts, and if none is missing, complete the upload with the ETags you listed. Then ask storedSize for
// the object's size, whatever the list said: at the row's size, the upload is finished, whoever joined
// it. If it isn't, throw upload_gone when the list or the completion failed with NoSuchUpload, and
// incomplete when parts are missing. Throw any other error as it is.
// Then the database's part, one short transaction: mark the row uploaded, with uploaded_at now and no
// upload_id, only if it's still uploading, and insert the event only if that changed the row. If it
// didn't, read the row again and answer from that. On any error, roll back and give the client back with
// it: client.release(err).
export async function completeUpload({ pool, s3, ownerId, attachmentId }) {
  throw new Error('completeUpload: not written yet (Step 3)');
}
```

```bash
MEDIA_TESTS=1 node --test --test-name-pattern='go straight|resumes|wrong size|stops working|one transaction' test/ch36.test.mjs
```

The resume test stops the client after one part, as a closed laptop would. Another puts a part that's too short, then one too long, straight into the store, and checks that each counts as missing; a presigned URL refuses either. The test that uploads a whole file also starts ten completions against a store that never answers, and asks for a note, which must still come.

The last checks that completing is one transaction, with its event inside it, and that a completion that fails gives its client back with the error, as Chapter 4's `inTransaction` does. A client that resumes an upload the store has already joined is told nothing is missing. Then the test aborts an upload in the store, and checks that its status and its completion both answer 410 with the code `upload_gone`, while a store that merely fails to answer stays an error. A 500 would tell the client to retry an upload that can never finish; 410 tells it to start a new one, and `resumeUpload` throws with that code so its caller can. Last comes the sweep. When the store is down, it must leave the rows alone. By default, it must take only what is over a day old. Every upload it aborts is marked `expired`, answers 410 the same way, and is left out of the note's list, and an upload whose note was deleted is aborted in the store too.

<details><summary>Hint 1: the store first, then one short transaction</summary>

Read the row with `attachmentOf(pool, ownerId, attachmentId)`. If its status is `expired`, throw `upload_gone`: the sweep aborted it. If it's `uploaded` or later, return it. Otherwise `listParts`, and collect every part number from 1 to `partCountOf(a)` whose listed size isn't `expectedSize(a, n)`. If there are none, complete the upload with the listed ETags, in part order. Put both calls in one `try`: `NoSuchUpload` from either means the upload is dropped or already joined, so note it and go on, and throw any other error as it is.

Now ask `storedSize`, which returns null for a HEAD that answers `NotFound`. At the row's size, the upload is finished. If not, throw `upload_gone` if you noted `NoSuchUpload`, or `incomplete` with the part numbers as `missing`. Ask even when parts are missing: while another completion finishes, the store is already clearing its parts away.

Only then `pool.connect()` and `BEGIN`. The `UPDATE` ends with `WHERE id = ... AND status = 'uploading'`, and its `rowCount` tells whether you changed the row. If it's 1, insert the outbox row, with the payload the comment gives. Commit. If it was 0, read the row again: gone is `not_found`, `expired` is `upload_gone`, and otherwise return its status. In `catch`, roll back, and in `finally` give the client back with the error if there was one, `client.release(err)`.

`uploadStatus` starts the same way: an `expired` row is `upload_gone`. It asks `storedSize` only when `listParts` fails with `NoSuchUpload`.

</details>

### Step 4: thumbnails

Write `makeThumbnails` in `attachments/thumbnails.mjs`:

```js
// Handles one event. For attachment.uploaded: an image whose bytes are what it says gets one WebP
// thumbnail per width in WIDTHS (never wider than the original, and never taller than MAX_SIDE), stored
// as thumbs/<sha256>.webp and recorded in thumbnails with its real width and height (two that come out
// the same size are recorded once), then the attachment is marked ready. A file whose bytes are another
// format, or that sharp can't decode, is marked rejected with a reason: "declared <the content type>,
// but the bytes are <sharp's format>" (such as "declared image/png, but the bytes are jpeg"), or
// "cannot decode: <sharp's message>". A PDF is marked ready with no thumbnails if its first five bytes
// are %PDF-, and rejected if not, with "declared application/pdf, but the bytes aren't a PDF"; read only
// those bytes. A file the store no longer has is rejected with "the original is gone from the store".
// Make every thumbnail before writing any, so an image that fails to decode partway is rejected, not
// retried forever. Returns 'ready', 'rejected', 'done' (already ready or rejected: a repeat) or
// 'ignored' (another type of event, or an attachment that's gone). Safe to run twice for one event.
//
// TODO (Step 4): the event carries the payload you wrote in Step 3 as event.note. Read the attachment by
// its attachmentId, then the original with readObject: for a PDF, only its first bytes, with a range.
// Decode inside countDecoding, which takes a function that returns { thumbs } or { reason }, and give
// every sharp(original, options) the options limitInputPixels: MAX_PIXELS and failOn: 'error', which
// refuses a file cut short and lets small mistakes in its header pass. In there, let sharp read the
// format, make every thumbnail, and catch a failure to decode. After it, write each thumbnail, named
// thumbs/<sha256 of its bytes>.webp, with its ContentType, record its real size (sharp's info), and
// mark the attachment ready. Every write must be safe to repeat.
export async function makeThumbnails({ pool, s3, event }) {
  throw new Error('makeThumbnails: not written yet (Step 4)');
}
```

```bash
MEDIA_TESTS=1 node --test --test-name-pattern='worker (checks|rejects)' test/ch36.test.mjs
```

The tests send pictures of random pixels, so their thumbnails are new bytes on every run, a photo stored sideways with an EXIF note to turn it, a screenshot 20,000 pixels tall, and a PNG cut in half, whose header reads but whose pixels don't. A PNG of about 1 KB claims 50.4 million pixels. No test kills your worker: they set the row's `decodings` by hand instead.

<details><summary>Hint 1: sharp in three calls</summary>

`await sharp(original, options).metadata()` throws for bytes that aren't an image, and its `format` is `jpeg`, `png` or `webp`; compare `FORMATS[format]` with the declared type. Then, for each width, `sharp(original, options).rotate().resize({ width, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true })` gives the bytes and their real size, `info.width` and `info.height`.

Do all of it in the function you give to `countDecoding(pool, a.id, async () => { ... })`, inside one `try`. Return `{ thumbs }` when every thumbnail is made, `{ reason }` for another format, and from the `catch` a reason with `cannot decode:` and sharp's message. `countDecoding` returns what your function returned, or a reason of its own.

</details>

<details><summary>Hint 2: what goes around it</summary>

Before it, `readObject(s3, a.object_key)`, or `readObject(s3, a.object_key, 'bytes=0-4')` for a PDF, whose first five bytes are all you need. Null means the original is gone: reject it. Don't catch anything else, so a store that's down fails the event, and the bus delivers it again.

After it, reject the file if there's a reason. If not, hash each thumbnail's bytes for its key, `PutObjectCommand` them with `ContentType: 'image/webp'`, and insert the row with its real size and `ON CONFLICT DO NOTHING`, so a repeat writes nothing new. Then mark the attachment ready.

</details>

### Step 5: sign URLs for the edge

Write `signMediaUrl` in `attachments/signing.mjs`:

```js
// Returns a URL for the object at key, through the edge, that works until a whole hour at least
// ttlSeconds from now: `${base}/media/${key}?exp=${exp}&sig=${sig}`. exp is that hour, in Unix
// seconds, and sig is the MD5 of `${exp}/media/${key} ${secret}`, in base64url without padding: what
// nginx computes from secure_link_md5 "$secure_link_expires$uri <secret>". Rounding exp to the hour
// gives every request in that hour the same URL, so a browser can reuse its cached copy.
//
// TODO (Step 5).
export function signMediaUrl(key, { secret, now = Date.now(), ttlSeconds = 3600, base = '' }) {
  throw new Error('signMediaUrl: not written yet (Step 5)');
}
```

```bash
MEDIA_TESTS=1 node --test test/ch36.test.mjs
```

All 12 pass. The end-to-end test runs the relay, and `attachments/worker.mjs` in a process of its own, as you'd run it, on a Redis database apart from your app's. It lists the note's attachments through the API, and fetches a thumbnail through the edge twice: `MISS`, then `HIT`.

<details><summary>Hint 1: the expiry and the signature</summary>

The expiry is the next whole hour at least `ttlSeconds` away, and the signature is an MD5 in base64url, without padding, as the edge's `secure_link_md5` line spells it:

```js
const exp = Math.ceil((Math.floor(now / 1000) + ttlSeconds) / 3600) * 3600;
const sig = createHash('md5').update(`${exp}${uri} ${secret}`).digest('base64url');
```

</details>

### Step 6: look at the edge

Sign a URL for the largest thumbnail the tests made, and fetch it twice:

```bash
KEY=$(psql -tA notes_test_ch36 -c "SELECT object_key FROM thumbnails ORDER BY bytes DESC LIMIT 1")
URL=$(node -e "import('./attachments/signing.mjs').then((m) => console.log(m.signMediaUrl(process.argv[1], { secret: 'dev-edge-secret', base: 'http://localhost:8095' })))" "$KEY")
curl -sI "$URL" | grep -i 'x-cache-status\|content-type\|cache-control'
curl -sI "$URL" | grep -i x-cache-status
curl -sI "${URL/exp=/exp=1}" | head -1
docker compose -f compose.media.yaml exec edge find /var/cache/nginx/media -type f
```

The first request is a `MISS`, the second a `HIT`, and the URL with its expiry changed gets `403 Forbidden`. The cache's files are named by the MD5 of their keys. When you're done, `docker compose -f compose.media.yaml down` stops the stack, and adding `-v` deletes the store's data too.

## Break it

1. **Let the SDK add its checksums.** In `attachments/s3.mjs`, delete the `requestChecksumCalculation` and `responseChecksumValidation` lines. Every upload test fails with a message like `part 3: 400 <?xml version="1.0" encoding="UTF-8"?> <Error><Code>BadDigest</Code><Message>The Content-Md5 you specified did not match what we received.</Message>`: each presigned URL carried the checksum of an empty body.
2. **Trust the declared type.** In `makeThumbnails`, delete the line that compares `FORMATS[format]` with the content type. The rejection test fails with `a JPEG declared as a PNG: trust the bytes, not the declared type`.
3. **Forget to turn the photo.** Delete `.rotate()`. The worker test fails with `shown upright the photo is 400 wide and 600 tall, so 320 wide is 480 tall`: the thumbnail came out sideways, and with no metadata left to fix it.
4. **Key the cache by the whole URL.** In `deploy/nginx-edge.conf.template`, change the `proxy_cache_key` line to key on `request_uri`, the path with its query, then `docker compose -f compose.media.yaml restart edge`. The end-to-end test fails with `a URL signed later shares the cached copy: the signature isn't part of the cache key`, and `'MISS' !== 'HIT'`: every new signature fetched the object from the origin again. Put the line back, and restart the edge.

## Check

**1. Why don't the bytes of an upload pass through the app server?**

<details><summary>Answer</summary>

An upload holds its connection for as long as the user's network takes, minutes on a phone, so an app that relays uploads spends its connections, memory and bandwidth on waiting, and its capacity becomes its bandwidth. With presigned URLs the app does a few small requests per upload (start, perhaps a status, complete) and the store, which is built to take bytes from many clients, takes them directly. The app still decides who may upload what, because only it can sign.

</details>

**2. What can a browser do with a presigned part URL, and what can't it do?**

<details><summary>Answer</summary>

It can PUT one part, of one upload, to one key, until the URL expires: the signature covers the method, the bucket and key, the upload id and the part number, and the expiry. It can't read anything, upload to another key or another upload, or use the URL after it expires, because the store recomputes the signature from all of those and refuses any change. It never sees the app's secret key. The lab also signs each part's size, so the store refuses a body of any other size; without that, a part URL would take up to 5 GiB.

</details>

**3. An upload is cut off after 7 of its 12 parts. What does the client do, and why doesn't it need to remember anything but the attachment's id?**

<details><summary>Answer</summary>

It asks the app for the upload's status. The app lists the parts the store has, keeps those of the right size, and signs fresh URLs for the missing ones; the client sends those, then asks the app to complete. The store is the record of what arrived, and the app completes with the ETags the store lists, so the client never needs its own list of parts or ETags.

</details>

**4. A thumbnail's URL expires within two hours, but the edge keeps its copy for 7 days. Why is that safe, and why doesn't the signature change the cache key?**

<details><summary>Answer</summary>

The thumbnail is named by the hash of its bytes, so its key can never hold other bytes: a copy of it can't go stale. The signature only decides who may have it, and the edge checks that on every request before it looks in its cache. Leaving the signature out of the cache key lets every signed URL for the object share one copy; with it in, each new signature would miss, and fetch the object from the origin again. The edge must then forward nothing the key leaves out: it drops the query, or one request with `?metadata=true` would put other bytes in the cache under that key.

</details>

**5. Why does the worker check the image's bytes, when the browser already said it was a PNG?**

<details><summary>Answer</summary>

The content type is whatever the client sent: a renamed file, a mistake, or an attack. An HTML page labeled as an image is one, since a browser that guesses types might run it. sharp reads the format from the bytes themselves, and the worker rejects a file that isn't an image or isn't the one it claims to be. The edge's `nosniff` header stops a browser from guessing, and serving user content from its own domain limits what a file that slips through can do.

</details>

## Hard problems

**1. Video in HLS.** Add `video/mp4` to `TYPES`, and raise `MAX_SIZE`, then make the worker turn an uploaded video into HLS with ffmpeg: renditions at 360p and 720p, segments of about 6 seconds, a playlist for each and a master playlist. Store the segments as objects, sign the master playlist's URL, and play it in a browser through the edge, with hls.js or Safari. Done when a 2-minute video plays, the player switches rendition when you slow the network in DevTools, and the edge's log shows the segments as cache hits on a second viewing.

<details><summary>Answer</summary>

Signing is the tricky part: a playlist lists its segments by relative URL, and each segment needs a valid signature too. Either sign a prefix rather than each URL, or rewrite each playlist as it's served, adding a signature to every line. Cloud CDN's signed URL prefixes and CloudFront's signed cookies sign a prefix; with nginx, sign the path up to the video's folder, extracted with a `map`, in `secure_link_md5`. Segments are immutable, so they cache for as long as you like; the master playlist of a live stream changes, so it gets a short lifetime.

</details>

**2. Design drill: Dropbox.** Design file sync for a hundred million users: files split into chunks named by their hash, uploads that send only the chunks the server doesn't have, sync between a user's devices, and conflicts when two devices edit one file. Done when your design covers the chunk store, the metadata database, how a device learns of changes (Chapter 31's realtime path), and what happens to a chunk nobody uses any more; compare it with Jordan has no life's Dropbox and Magic Pocket videos and AlgoMaster's Design Google Drive.

<details><summary>Answer</summary>

Split files into chunks of a few MB and name each by its hash, like the lab's thumbnails: the client hashes its chunks first and asks which ones the server lacks, so an edit to a big file uploads one chunk, and identical files across users are stored once. A file is a list of chunk hashes, with a version, in a metadata database sharded by user; a device subscribes to its user's change log and pulls new versions. Two edits to one version make a conflict copy rather than a merge. Chunks are reference-counted, or swept by a garbage collector, after a grace period.

</details>

**3. Design drill: Instagram and YouTube.** Design the photo path for Instagram, with Chapter 30's feed: sizes for each screen, a CDN, and what a celebrity's new post does to it. Then design YouTube's upload-to-playback path: transcoding, renditions and the CDN's share of the traffic. Done when each design names its storage, its processing queue and its cache keys, with Chapter 25's numbers for bandwidth; compare them with AlgoMaster's Design Instagram and Design YouTube and Jordan has no life's Netflix + YouTube.

<details><summary>Answer</summary>

Instagram: store each photo once, with thumbnails at a few widths for each screen, named by their hashes so a CDN can cache them for good; the feed (Chapter 30) carries keys, and the client builds the URLs. A celebrity's post is one object that millions fetch: each edge misses once, and request coalescing (nginx's `proxy_cache_lock`) keeps those misses from reaching the origin together. YouTube: the upload goes to an object store, as the lab's does; a queue of transcoding jobs, one per rendition, writes segments and playlists; and the CDN serves almost every byte, keyed by each segment's path. Chapter 25's arithmetic shows why: a million viewers at 5 Mbit/s is 5 Tbit/s, which only a CDN's many edges can carry.

</details>

**4. A browser uploader.** Write a page in `public/` that uploads a file with a progress bar, three parts at a time, and resumes after the tab is closed: keep the attachment's id in `localStorage`, and slice the file again from the file picker. Done when a 90 MB upload survives closing the tab at 50%, and your write-up says what the store's CORS rules had to allow.

**5. Garbage collection.** Deleting a note deletes its attachment rows but not their objects, and two attachments can share a thumbnail. Write a sweeper: list the store's keys, keep those the tables still name, and delete the rest that are older than a day. Done when a test shows a deleted note's original and its unshared thumbnails gone, a shared thumbnail kept, and an upload in progress untouched, and when the bucket has a lifecycle rule that aborts uploads left unfinished for a day.

<details><summary>Answer</summary>

It's mark and sweep: mark every key the tables name (originals, thumbnails, and uploads in progress), list the store by prefix, and sweep the unmarked. The grace period matters because the listing and the tables are read at different moments: an object written just after the marking would otherwise be swept while its row is being written. A thumbnail shared by two attachments is marked while either still exists, so no reference count is needed. An unfinished upload isn't an object, so the list never shows it. The hourly sweep aborts it, and the bucket's `AbortIncompleteMultipartUpload` rule, set with `PutBucketLifecycleConfigurationCommand`, does so when no worker runs.

</details>

## Write-up

In `notes/ch36.md`, write three things. First, the path of an attachment's bytes, from the file picker to a cache hit at the edge, as a numbered list in your own words. Second, why a presigned URL, a content-hashed name and a signature left out of the cache key each make the system cheaper or safer. Third, what your Step 6 showed: the headers on a miss and a hit, and what changed when you changed the signature.

## At work

For a feature at work that stores or serves user files:

1. Find whether uploads go through an app server or straight to storage, and whether a cut-off upload can resume.
2. Find how files are named, and how long a browser and a CDN may cache them.
3. Find who can read a file, how that's checked at the edge, and how long a leaked link works.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find user files that anyone with a link can read forever, or that are served from the app's own domain without `nosniff`, report it through your team's usual channel, never in this public repo.
