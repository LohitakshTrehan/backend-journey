# backend-journey

My path from frontend engineer to owning features across the whole stack: backend, distributed systems, system design and AI. It runs on the book *From the Browser Down*, with hands-on labs and a write-up for every chapter.

- **The living book** (edit, comment, ask Claude): https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD
- **The book as Markdown:** [`book/`](book/README.md), a snapshot exported from the living book

## Layout

```
book/            the book, one Markdown file per chapter, plus its diagrams
labs/            standalone labs, one folder per chapter (Chapters 1 and 2)
notes-app/       the app that grows through Chapters 3 to 5, starting at Chapter 3
starters/        files to add to notes-app when you reach Chapters 4 and 5
notes/           your write-ups (ch01.md, ch02.md, ...) and your L6 work log
```

## How to work a chapter

1. Read the chapter in the book, with its **Read alongside** list.
2. Do the lab in its folder. Run the tests until they pass: `node --test` in `labs/...`, or `npm test` in `notes-app/`.
3. Do the **Break it** steps and answer the **Check** questions.
4. Write `notes/chNN.md`, and add an entry to `notes/work-log.md` for the **At work** task.
5. Push to a branch named after the chapter (for example `ch03`) and open a pull request. Ask Claude to review it.

## Part I progress

- [ ] 1 · Following one request
- [ ] 2 · Networking
- [ ] 3 · Your first API server
- [ ] 4 · SQL and relational databases
- [ ] 5 · Shipping it: app live, CI green, a redeploy drops no requests
