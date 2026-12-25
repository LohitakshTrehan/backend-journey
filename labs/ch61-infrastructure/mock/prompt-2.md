# Sealed: problem 2, an in-memory file system

Open this only when your 90-minute clock starts.

Build a small file system that lives in memory, with absolute paths such as `/home/ana/notes.txt`.

- `mkdir(path)` makes a directory and every missing directory above it.
- `write(path, text)` creates or replaces a file, and `append(path, text)` adds to one; both make missing directories above it. `read(path)` returns a file's text.
- `ls(path)` lists a directory's entries in name order; for a file, it lists the file's own name.
- `delete(path)` removes a file, or a directory with everything below it. The root can't be deleted.
- A path that names a file where a directory is needed, or the other way around, is an error.

## Every problem

Decide the facade yourself: the class and methods a caller uses. Say what's out of scope before you build.
