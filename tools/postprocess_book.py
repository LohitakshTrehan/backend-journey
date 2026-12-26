#!/usr/bin/env python3
"""Turn a Claude Docs markdown export of one tab into its book/ version.

Usage: python3 tools/postprocess_book.py EXPORTED.md book/part-1-behind-the-api/01-following-one-request.md

- Toggle bullets ("- Answer", "- Hint ...") become collapsible <details> blocks.
- "*Diagram: <title> (...)*" placeholders become images, using DIAGRAMS below. A diagram
  drawn from data rows (claude.Visualize) exports as "*Chart: <title> (...)*", handled the same way.
  A diagram missing from DIAGRAMS stays a placeholder and is reported: take a
  screenshot of the widget, save it under book/images/, and add it here.
- A widget whose embed caption starts with "interactive" also gets a line under its image, because
  the image can't be played with: a link to its page, book/assets/<image's name>/index.html, which
  tools/widget_pages.mjs builds, and one to its tab in the living book. The tab's id comes from
  AGENTS.md's list ("Ch 2 `e33dd85e-4e7b`"). A picture without a page keeps the living book's link
  alone, with a warning.
- An uploaded picture exports as "*Image: <alt text>*": add the start of its alt text to PICTURES below.
"""
import os
import pathlib
import re
import sys

# Uploaded pictures, by the start of their alt text (the export writes "*Image: <alt>*").
PICTURES = {
    'Grafana showing the trace of one GET': 'ch11-grafana-trace.png',
}

# Start of a diagram's title -> image file under book/images/.
DIAGRAMS = {
    'A cross-stack design by week': 'roadmap.png',
    'A new connection costs': 'ch01-request-journey.png',
    'The resolver asks each server itself': 'ch02-dns-lookup.png',
    'Slow start: the limit doubles': 'ch02-slow-start.png',
    'Each handshake costs a round trip': 'ch02-handshakes.png',
    'HTTP/2 holds everything behind a lost packet': 'ch02-lost-packet.png',
    'A percentile picks a real request': 'ch01-percentiles.png',
    'One request, two rulers': 'ch01-timers.png',
    'HTTP/1.1 is plain text': 'ch01-bytes.png',
    'A timeout looks the same': 'ch03-lost-message.png',
    'A join makes one row': 'ch04-join.png',
    'A connection nobody gives back': 'ch04-pool.png',
    'An index finds one title': 'ch04-btree.png',
    'The row was found': 'ch04-plan.png',
    'The same signal at the same moment': 'ch05-sigterm.png',
    'Two versions overlap': 'ch05-rename.png',
    'What your deploy commands': 'ch05-deploy.png',
    'Both sides end with the same key': 'ch02-key-exchange.png',
    'Part I follows one request': 'part-1-map.png',
    'A Google sign-in joins': 'ch06-linking.png',
    'Signing out kills every copy': 'ch06-session-or-jwt.png',
    'Every request starts': 'ch03-request-pipeline.png',
    'Three checks guard one sign-in': 'ch06-sign-in-with-google.png',
    'The browser says who is asking': 'ch07-csrf.png',
    "The attacker can't get in": 'ch07-ssrf.png',
    'The number after the slash': 'ch07-address-range.png',
    'The order of a write decides': 'ch08-write-order.png',
    'With 5 misses in 100 reads': 'ch08-p99.png',
    'The same burst of misses': 'ch08-stampede.png',
    'Nothing leaves the stream': 'ch09-stream.png',
    'Without randomness, every retry': 'ch09-backoff.png',
    'Looking and then inserting': 'ch10-one-insert.png',
    'An offset counts from the top': 'ch10-pages.png',
    'Protobuf sends a field': 'ch10-bytes.png',
    'One thread, two requests': 'ch11-context.png',
    'A histogram knows the bucket': 'ch11-histogram.png',
    'The query adds the copies first': 'ch11-p99-query.png',
    'The closed test goes quiet': 'ch12-freeze.png',
    'What Postgres reads': 'ch12-reads.png',
    'SIGTERM goes to process 1': 'ch13-pid-1.png',
    'A changed layer rebuilds': 'ch13-layers.png',
    'Containers share one kernel': 'ch13-kernel.png',
    'The same hashes': 'ch14-hashes.png',
    'The list knows its oldest': 'ch14-lru.png',
    'One app, and the chapter': 'part-2-map.png',
    'Name the partition, and the answer': 'ch17-partition.png',
    'The same nine values on disk': 'ch17-row-or-column.png',
    'A varint spends one bit of each byte': 'ch18-varint.png',
    'Binary finds a field by its number': 'ch18-number-or-name.png',
    "The writer's schema cuts the bytes": 'ch18-avro-schemas.png',
    'Each level waits one stop further': 'ch19-commit-levels.png',
    'About 100 bytes behind can mean': 'ch19-held-commit.png',
    'With w + r > n, even the unluckiest': 'ch19-quorum-overlap.png',
    'A fifth node: hash mod N moves': 'ch20-fixed-slots.png',
    'The index decides who pays': 'ch20-tag-index.png',
    'Two logs share no order': 'ch20-two-logs.png',
    'When the snapshot is taken': 'ch21-versions.png',
    'Two likes at once': 'ch21-two-likes.png',
    'With no pins yet': 'ch21-pin-lock.png',
    'A clock that runs fast': 'ch22-fast-clock.png',
    'Corner to corner on the grid': 'ch22-grid-star.png',
    'Once Alice has the final score': 'ch23-linearizable.png',
    'seq-kv may give a node an old total': 'ch23-stale-read.png',
    'After its yes, Shard A': 'ch23-in-doubt.png',
    'Four of the six papers describe one stack': 'ch24-paper-stack.png',
    'If neither clock covers the other': 'ch24-vector-clocks.png',
    'One data system, and the chapter': 'part-3-map.png',
    'Two increments can add up to one': 'ch15-two-increments.png',
    'The buffer is the limit': 'ch15-channel-slots.png',
    'kill -9 loses nothing': 'ch16-power-cut.png',
    'Drop the tombstones, and one crash': 'ch16-compaction-crash.png',
    'A read stops at the first place': 'ch16-lsm-read.png',
    'A page can run out of slots': 'ch16-dead-slots.png',
    'Every way makes the second buyer wait': 'ch33-four-ways.png',
    'A takeover that forgets the old token': 'ch33-lost-token.png',
    'After every transfer, the two bars': 'ch34-two-bars.png',
    'In either order, and however often': 'ch34-webhook-order.png',
    'Everyone takes locks from left to right': 'ch34-lock-order.png',
    'The tenth use of a word': 'ch35-bm25-curve.png',
    'Each letter leads to a list': 'ch35-trie-lists.png',
    'Snapshot first, and a write': 'ch35-mark-first.png',
    'The browser remembers one id': 'ch36-resume-upload.png',
    'A new signature still finds': 'ch36-signed-urls.png',
    'Nothing refills the bucket': 'ch27-token-bucket.png',
    'Only the last address was written': 'ch27-forwarded-for.png',
    'Past 400 a second, every second': 'ch28-spike-wait.png',
    'Once 12 requests run, only saves': 'ch28-slots.png',
    "nginx's configuration decides whether a refusal": 'ch28-refused-copy.png',
    'Reacting took about 26': 'ch28-copies-arrive.png',
    'Two writes can be cut apart': 'ch26-dual-write.png',
    'However the events arrive': 'ch26-late-event.png',
    'Redis works around a failed event': 'ch26-failed-event.png',
    'A relay with nothing to send': 'ch26-slot-heartbeat.png',
    'A retry reuses its key': 'ch32-one-delivery.png',
    'On two nights a year': 'ch32-quiet-nights.png',
    'One event, two matching watches': 'ch32-two-watches.png',
    'Two chains: requests size the servers': 'ch25-two-chains.png',
    'Slower answers mean more requests': 'ch25-in-progress.png',
    'When requests come at random': 'ch25-queueing.png',
    'The process stops trusting its worker ID': 'ch29-frozen-lease.png',
    'A small step back makes callers wait': 'ch29-clock-back.png',
    'A redirect looks up one code': 'ch29-shortener.png',
    'Fan-out on write pays when you post': 'ch30-two-costs.png',
    'Wherever server A dies': 'ch31-server-dies.png',
    "Bo's screen never skips a number": 'ch31-gap-and-sync.png',
    'Ann adds an s, Bo deletes the c': 'ch31-three-merges.png',
    'One stream of events, and the services': 'part-4-map.png',
    'Two kinds of window follow the clock': 'ch37-window-kinds.png',
    'The watermark decides when the 9:00 count': 'ch37-watermark-delay.png',
    'Same clicks, same delay': 'ch37-watermark-ticks.png',
    'A replay sends 9:00 a second time': 'ch37-replay-sink.png',
    'If no answer can come back': 'ch38-three-timers.png',
    'A refusal goes straight out': 'ch38-nested-patterns.png',
    'The hour decides when the page starts': 'ch38-page-windows.png',
    'One ranked list, three scores': 'ch44-three-scores.png',
    'Kappa counts only the agreement': 'ch44-kappa.png',
    'A schema bans what breaks': 'ch45-schema.png',
    'Two thin matrices change every number': 'ch45-rank.png',
    'Every model jumped when it had': 'ch45-sources.png',
    'The path of a question, and the chapter': 'part-5-map.png',
    'The model remembers nothing between calls': 'ch46-run-tokens.png',
    'An approval goes through only if': 'ch46-two-approvals.png',
    'It takes all three to steal': 'ch46-lethal-trifecta.png',
    'The host starts your server': 'ch46-mcp-messages.png',
    'Hold back a bracket until': 'ch47-held-bracket.png',
    'The check compares words and numbers': 'ch47-grounding-check.png',
    'An open breaker turns a 30-second': 'ch47-hung-model.png',
    'A fixed batch waits for its longest answer': 'ch48-batching.png',
    'The weights are paid for once': 'ch48-memory.png',
    'A long prompt read whole freezes everyone': 'ch48-chunks.png',
    'Copy a model that fits on one GPU': 'ch48-split.png',
    'A million people are up to 133,000 answers at once': 'ch48-million.png',
    'The best threshold is the one': 'ch51-best-threshold.png',
    'Each new tree is fitted to the errors': 'ch51-boosting.png',
    'k-means always stops': 'ch51-k-means.png',
    'Each ReLU adds one bend': 'ch52-relu-bends.png',
    'A value used twice': 'ch52-used-twice.png',
    'With small starting weights': 'ch52-fading-signal.png',
    'Common pieces become one token': 'ch40-merges.png',
    'Top-k and top-p cut the list': 'ch40-sampling-knobs.png',
    'One pass reads the prompt': 'ch40-read-write.png',
    'The network cuts bytes': 'ch41-cut-bytes.png',
    'A running call holds the most': 'ch41-budget-hold.png',
    'The shape decides which numbers meet': 'ch49-numpy-shapes.png',
    'The slope adds up every error, times its feature': 'ch49-loss-slope.png',
    'One learning rate has to suit the steep direction': 'ch49-narrow-valley.png',
    'The true class is pushed up by as much': 'ch49-class-pushes.png',
    'Each word votes, and the sigmoid': 'ch50-word-votes.png',
    'A higher threshold hides fewer messages from friends': 'ch50-threshold.png',
    'Too light a penalty memorizes': 'ch50-penalty-loss.png',
    'No model is judged on a window': 'ch55-windows.png',
    'Two thin tables, 84,000 numbers': 'ch55-thin-tables.png',
    'A popular movie is a wrong answer': 'ch55-in-batch.png',
    'A bin that grew and a bin that shrank': 'ch55-psi-bins.png',
    "Chapter 55's recommender is built": 'part-6-map.png',
    'Direction is the meaning': 'ch42-three-measures.png',
    'A short list gets stuck': 'ch42-ef-search.png',
    "The index doesn't know about owners": 'ch42-owner-filter.png',
    'Being in both lists can beat': 'ch42-rank-fusion.png',
    'With a 40-word overlap': 'ch43-chunk-overlap.png',
    'Read apart, passages can be read in advance': 'ch43-two-encoders.png',
    'Too low lets in what the book': 'ch43-min-score.png',
    'The call still goes down to storage; the dependency now points up': 'ch56-two-arrows.png',
    'One edit in the parent, and express orders of $50 and over ship free': 'ch56-skipped-call.png',
    'Strategy cuts the code by kind; a sealed switch cuts it by operation': 'ch57-two-cuts.png',
    'Delivered at once, b reaches the second listener before a does': 'ch57-event-order.png',
    'The same three layers, and only one order is right': 'ch57-layer-order.png',
    'One small kernel, slid over the picture': 'ch53-sliding-kernel.png',
    'Two pools stretch six small kernels': 'ch53-layer-views.png',
    "In training mode, an image's number depends on its neighbors": 'ch53-batch-norm.png',
    'Every schedule that ended low beat': 'ch53-four-schedules.png',
    'Each position blends the values whose keys match its query': 'ch54-one-query.png',
    'Each position reads itself and what came before': 'ch54-causal-mask.png',
    'After the prompt, the cache computes one token a step': 'ch54-kv-cache.png',
    'A straight reshape gives head 2': 'ch54-split-heads.png',
    'Smaller locks make fewer buyers wait': 'ch60-lock-sizes.png',
    'If the clock steps back, an expired hold': 'ch60-clock-steps-back.png',
    'The cents left over go to the shares': 'ch60-last-cents.png',
    'Both limit to 10 a second, but the bucket': 'ch61-burst-on-top.png',
    'After a slow run, fixed rate catches up': 'ch61-two-schedules.png',
    'A message can land after the last look': 'ch61-stranded-message.png',
    'Three chapters of parts, then nine builds': 'part-7-map.png',
    'With one condition, a signal can wake': 'ch58-wrong-thread.png',
    'On ARM, a flag can be seen before its message': 'ch58-ask-for-order.png',
    'One volatile flag also carries the message': 'ch58-volatile-flag.png',
    'The counters only grow; the slots are used': 'ch58-ring-slots.png',
    'A fare gate: two states, two events': 'ch59-fare-gate.png',
    'LOOK goes no further than its last stop': 'ch59-one-trip.png',
    'A car past the call, or going the other way, pays': 'ch59-car-costs.png',
    'Reads try Redis first': 'ch08-cache-aside.png',
    'A job is acknowledged only after': 'ch09-job-lifecycle.png',
    'Only the request that claims the key': 'ch10-idempotency-keys.png',
    'One request, three signals': 'ch11-request-signals.png',
    'Each fix roughly doubled': 'ch12-knee.png',
    'Three copies behind one door': 'ch13-compose.png',
    'One thread runs your JavaScript': 'ch14-event-loop.png',
    'Two limits stand between': 'ch15-two-limits.png',
    'Writes append, the index finds': 'ch16-log-store.png',
    'The same notes, three shapes': 'ch17-data-shapes.png',
    'Binary keeps what an old client cannot read': 'ch18-round-trip.png',
    'Remember both positions, and no reload': 'ch19-read-router.png',
    'One point per node gives n1 most': 'ch20-ring.png',
    'Both check, then both write': 'ch21-write-skew.png',
    'The storage refuses a write with an older token': 'ch22-fencing.png',
    'Only an entry a majority stores becomes a grant': 'ch23-raft-lock.png',
    'Commit wait makes a later transaction get a larger timestamp': 'ch24-commit-wait.png',
    'Latency climbed well before the estimated ceiling': 'ch25-knee.png',
    'Each service owns its database': 'ch26-split.png',
    'The same two bursts: only the fixed window': 'ch27-windows.png',
    'A scheduled match, a sudden drop': 'ch28-scaling.png',
    'A Snowflake ID: 41 bits': 'ch29-layout.png',
    'Ordinary posts are copied ahead': 'ch30-feed-paths.png',
    'A message is stored, then published to every server': 'ch31-chat-path.png',
    'An event becomes deliveries': 'ch32-pipeline.png',
    'A sale passes the gate': 'ch33-sale-path.png',
    'The ledger records a top-up only': 'ch34-top-up.png',
    'A reindex builds the next generation beside the live one': 'ch35-reindex.png',
    'The bytes go straight to the store': 'ch36-media.png',
    'Each reduce task reads one file from every map task': 'ch37-mapreduce.png',
    'Open, the breaker refuses at once': 'ch38-breaker.png',
    'Every editor of a note talks to its one owner': 'ch39-shared-notes.png',
    'Each new token runs the model again': 'ch40-loop.png',
    'No retry once a token has reached the browser': 'ch41-ask.png',
    'A search drops through the layers': 'ch42-hnsw.png',
    'A question becomes an answer with checked sources': 'ch43-rag.png',
    'The judge grades the answers, and your labels': 'ch44-evals.png',
    'LoRA learns the change to W': 'ch45-lora.png',
    'The agent asks until the model answers': 'ch46-agent-loop.png',
    'Each guard sits where its risk enters': 'ch47-answer-path.png',
    'Past a learning rate of 2, every step lands farther from the bottom': 'ch49-learning-rate.png',
    'The test set only receives': 'ch50-workflow.png',
    'A depth-2 tree asks only about income': 'ch51-tree.png',
    'Forward computes values': 'ch52-graph.png',
    'A convolution is one matrix product: each patch becomes a row': 'ch53-im2col.png',
    'Each block adds the changes from attention and the MLP to every token vector': 'ch54-block.png',
    'Three sources propose, the ranker orders': 'ch55-stages.png',
    'Every dependency points at an interface, and only Shop names the classes': 'ch56-design.png',
    'A message passes through each decorator from the outside in, then its channel': 'ch57-chain.png',
    'Each side publishes its own index with a release store; the other reads it with an acquire load': 'ch58-ring.png',
    "Dispatch and each car's state machine live in separate classes": 'ch59-elevator-design.png',
    'A sale moves left to right, and every way out leads back to IDLE': 'ch59-vending-states.png',
    "A hold stays HELD until it's confirmed": 'ch60-booking-hold.png',
    'Three of the four builds hand work to a queue': 'ch61-queue-worker.png',
}


def toggles(text):
    lines, out, i = text.split('\n'), [], 0
    while i < len(lines):
        # A toggle's summary, never a bullet that starts with "Answer". The export marks a list that
        # follows another list with "*" instead of "-", so the two stay apart.
        m = re.match(r'^[-*] (Answer|Hint(?: \d+)?: [^\n]*)$', lines[i])
        if not m:
            out.append(lines[i])
            i += 1
            continue
        j, body = i + 1, []
        while j < len(lines) and (lines[j] == '' or lines[j].startswith('  ')):
            body.append(lines[j][2:] if lines[j].startswith('  ') else '')
            j += 1
        while body and body[-1] == '':
            body.pop()
        while body and body[0] == '':
            body.pop(0)
        out += [f'<details><summary>{m.group(1)}</summary>', '', *body, '', '</details>', '']
        i = j
    return '\n'.join(out)


REPO = pathlib.Path(__file__).resolve().parent.parent
LIVING_BOOK = 'https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD'


def live_link(dest, book):
    """The living book's address, opened at this chapter's or part's tab when AGENTS.md lists it."""
    chapter, part = re.match(r'(\d+)-', dest.name), re.match(r'part-(\d)-', dest.parent.name)
    name = f'Ch {int(chapter.group(1))}' if chapter else f"Part {['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][int(part.group(1)) - 1]}" if part else None
    tab = name and re.search(rf'\b{name} `([0-9a-f]+-[0-9a-f]+)`', (book.parent / 'AGENTS.md').read_text())
    return f'{LIVING_BOOK}#{tab.group(1)}' if tab else LIVING_BOOK


def play_line(image, dest, book):
    """The line under an interactive picture: its page in book/assets/ (tools/widget_pages.mjs builds
    it, from the widget's code), and the living book. Build the page before exporting its tab."""
    page = book / 'assets' / pathlib.Path(image).stem / 'index.html'
    if not (REPO / page.relative_to(book.parent)).exists():
        print(f'warning: {image} is interactive and has no page: see tools/widget_pages.mjs', file=sys.stderr)
        return f'*Interactive in the [living book]({live_link(dest, book)}).*'
    return (f'*[Click here to play with this interaction]({os.path.relpath(page, dest.parent)}) (open it from your clone: '
            f'GitHub shows only its code), or use the [living book]({live_link(dest, book)}).*')


def diagrams(text, dest):
    book = next(p for p in [dest.parent, *dest.parent.parents] if p.name == 'book')

    def swap(m):
        indent, title = m.groups()  # a picture inside a list item is indented with it
        for prefix, image in DIAGRAMS.items():
            if title.startswith(prefix):
                rel = os.path.relpath(book / 'images' / image, dest.parent)
                shown, _, caption = title.partition(' (')
                line = f'\n\n{indent}{play_line(image, dest, book)}' if caption.startswith('interactive') else ''
                return f'{indent}![{shown}]({rel}){line}'
        print(f'warning: no image for diagram "{title}" in {dest}', file=sys.stderr)
        return m.group(0)

    def picture(m):
        indent, alt = m.groups()
        for prefix, image in PICTURES.items():
            if alt.startswith(prefix):
                return f"{indent}![{alt}]({os.path.relpath(book / 'images' / image, dest.parent)})"
        print(f'warning: no file for image "{alt}" in {dest}', file=sys.stderr)
        return m.group(0)

    text = re.sub(r'^( *)\*Image: (.+)\*$', picture, text, flags=re.M)
    return re.sub(r'^( *)\*(?:Diagram|Chart): (.+)\*$', swap, text, flags=re.M)


def widget_text(text):
    """Drops the block of widget labels the export puts beside a diagram's placeholder (found
    2026-12-22): every line of it but the last ends in a backslash. The labels are in the image."""
    blocks = text.split('\n\n')
    keep = []
    for i, block in enumerate(blocks):
        lines = block.split('\n')
        near = any(re.match(r'^ *\*(?:Diagram|Chart): .+\*$', b) for b in blocks[max(0, i - 1):i + 2] if b is not block)
        if near and len(lines) >= 2 and all(l.endswith('\\') for l in lines[:-1]) and not lines[0].startswith(('|', '`', '-', '<')):
            continue
        keep.append(block)
    return '\n\n'.join(keep)


# Plain-text tab names the export leaves behind -> relative links, by destination file name.
LINKS = {
    '00-start-here.md': [
        ('under it. The core parts are Part I \u00b7 Behind the API (1 to 5), Part II \u00b7 Backend toolkit (6 to 14), '
         'Part III \u00b7 How systems scale (15 to 24), Part IV \u00b7 System design (25 to 39) and '
         'Part V \u00b7 AI engineering (40 to 48). The optional ones are Part VI \u00b7 ML foundations (49 to 55) and '
         'Part VII \u00b7 Low-level design',
         'under it. The core parts are [Part I \u00b7 Behind the API](part-1-behind-the-api/README.md) (1 to 5), '
         '[Part II \u00b7 Backend toolkit](part-2-backend-toolkit/README.md) (6 to 14), '
         '[Part III \u00b7 How systems scale](part-3-how-systems-scale/README.md) (15 to 24), '
         '[Part IV \u00b7 System design](part-4-system-design/README.md) (25 to 39) and '
         '[Part V \u00b7 AI engineering](part-5-ai-engineering/README.md) (40 to 48). The optional ones are '
         '[Part VI \u00b7 ML foundations](part-6-ml-foundations/README.md) (49 to 55) and '
         '[Part VII \u00b7 Low-level design](part-7-low-level-design/README.md)'),
    ],
    'part-1-behind-the-api/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('1 \u00b7 Following one request', '01-following-one-request.md'),
            ('2 \u00b7 Networking', '02-networking.md'),
            ('3 \u00b7 Your first API server', '03-your-first-api-server.md'),
            ('4 \u00b7 SQL and relational databases', '04-sql-and-relational-databases.md'),
            ('5 \u00b7 Shipping it', '05-shipping-it.md'),
        ]
    ],
    'part-2-backend-toolkit/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('6 \u00b7 Authentication and authorization', '06-authentication-and-authorization.md'),
            ('7 \u00b7 Security essentials', '07-security-essentials.md'),
            ('8 \u00b7 Caching', '08-caching.md'),
            ('9 \u00b7 Background jobs and queues', '09-background-jobs-and-queues.md'),
            ('10 \u00b7 API design', '10-api-design.md'),
            ('11 \u00b7 Observability', '11-observability.md'),
            ('12 \u00b7 Load testing', '12-load-testing.md'),
            ('13 \u00b7 Containers', '13-containers.md'),
            ('14 \u00b7 Designing code', '14-designing-code.md'),
        ]
    ],
    'part-3-how-systems-scale/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('15 \u00b7 Go in a week', '15-go-in-a-week.md'),
            ('16 \u00b7 Storage engines', '16-storage-engines.md'),
            ('17 \u00b7 Data models', '17-data-models.md'),
            ('18 \u00b7 Encoding and schema evolution', '18-encoding-and-schema-evolution.md'),
            ('19 \u00b7 Replication', '19-replication.md'),
            ('20 \u00b7 Partitioning and consistent hashing', '20-partitioning.md'),
            ('21 \u00b7 Transactions and isolation', '21-transactions-and-isolation.md'),
            ('22 \u00b7 Faults, clocks and networks', '22-faults-clocks-and-networks.md'),
            ('23 \u00b7 Consistency and consensus', '23-consistency-and-consensus.md'),
            ('24 \u00b7 Reading the Google papers', '24-reading-the-google-papers.md'),
        ]
    ],
    'part-4-system-design/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('25 \u00b7 A method for system design', '25-a-method-for-system-design.md'),
            ('26 \u00b7 Service boundaries and events', '26-service-boundaries-and-events.md'),
            ('27 \u00b7 Rate limiter', '27-rate-limiter.md'),
            ('28 \u00b7 Traffic spikes and live events', '28-traffic-spikes-and-live-events.md'),
            ('29 \u00b7 IDs and a URL shortener', '29-ids-and-a-url-shortener.md'),
            ('30 \u00b7 News feed and fan-out', '30-news-feed-and-fan-out.md'),
            ('31 \u00b7 Chat and realtime', '31-chat-and-realtime.md'),
            ('32 \u00b7 Notifications', '32-notifications.md'),
            ('33 \u00b7 Bookings and flash sales', '33-bookings-and-flash-sales.md'),
            ('34 \u00b7 Payments and ledgers', '34-payments-and-ledgers.md'),
            ('35 \u00b7 Search and autocomplete', '35-search-and-autocomplete.md'),
            ('36 \u00b7 Media upload and CDN', '36-media-upload-and-cdn.md'),
            ('37 \u00b7 Batch and stream processing', '37-batch-and-stream-processing.md'),
            ('38 \u00b7 Reliability and operations', '38-reliability-and-operations.md'),
            ('39 \u00b7 Leading a design at Google', '39-leading-a-design-at-google.md'),
        ]
    ],
    'part-5-ai-engineering/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('40 \u00b7 How LLMs work', '40-how-llms-work.md'),
            ('41 \u00b7 Calling models from a backend', '41-calling-models-from-a-backend.md'),
            ('42 \u00b7 Embeddings and vector search', '42-embeddings-and-vector-search.md'),
            ('43 \u00b7 RAG pipelines', '43-rag-pipelines.md'),
            ('44 \u00b7 Evals', '44-evals.md'),
            ('45 \u00b7 Prompting, RAG or fine-tuning?', '45-prompting-rag-or-fine-tuning.md'),
            ('46 \u00b7 Tool use and agents', '46-tool-use-and-agents.md'),
            ('47 \u00b7 Shipping AI features', '47-shipping-ai-features.md'),
            ('48 \u00b7 Serving models at scale', '48-serving-models-at-scale.md'),
        ]
    ],
    'part-6-ml-foundations/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('49 \u00b7 Just enough math for ML', '49-just-enough-math-for-ml.md'),
            ('50 \u00b7 The ML workflow', '50-the-ml-workflow.md'),
            ('51 \u00b7 Classic models', '51-classic-models.md'),
            ('52 \u00b7 Neural networks from scratch', '52-neural-networks-from-scratch.md'),
            ('53 \u00b7 Deep learning with PyTorch', '53-deep-learning-with-pytorch.md'),
            ('54 \u00b7 Transformers from the inside', '54-transformers-from-the-inside.md'),
            ('55 \u00b7 Ranking, recommendations and ML in production', '55-ranking-recommendations-and-ml-in-production.md'),
        ]
    ],
    'part-7-low-level-design/README.md': [
        (f'| {name} |', f'| [{name}]({file}) |') for name, file in [
            ('56 \u00b7 Objects, interfaces and SOLID', '56-objects-interfaces-and-solid.md'),
            ('57 \u00b7 Design patterns that earn their place', '57-design-patterns-that-earn-their-place.md'),
            ('58 \u00b7 Concurrency for machine coding', '58-concurrency-for-machine-coding.md'),
            ('59 \u00b7 Machine coding: state machines', '59-machine-coding-state-machines.md'),
            ('60 \u00b7 Machine coding: bookings and money', '60-machine-coding-bookings-and-money.md'),
            ('61 \u00b7 Machine coding: infrastructure classes', '61-machine-coding-infrastructure-classes.md'),
        ]
    ],
}


def links(text, dest):
    for old, new in LINKS.get(f'{dest.parent.name}/{dest.name}', LINKS.get(dest.name, [])):
        if old not in text:
            print(f'warning: link text not found in {dest.name}: {old[:60]}', file=sys.stderr)
        text = text.replace(old, new)
    return text


def main(src, dest):
    dest = pathlib.Path(dest).resolve()
    text = links(diagrams(widget_text(toggles(pathlib.Path(src).read_text())), dest), dest)
    dest.write_text(text.rstrip('\n') + '\n')


if __name__ == '__main__':
    main(*sys.argv[1:3])
