# Sealed: the three problems

Read only the one you rolled.

## 1. Meeting rooms

Build the room booking behind a company's calendar. The office has rooms, each with a name and a number of seats. A booking asks for a time range and a number of people; the system picks the room, or says no.

- Times are half-open ranges, `[start, end)`: a meeting ending at 10:00 and one starting at 10:00 don't clash.
- A booking gets the smallest room with enough seats that is free for the whole range; among rooms of the same size, the one whose name sorts first.
- A booking can be cancelled by its id, which frees the room at once.
- The system answers which bookings a room has on a given day, in time order.
- Many people book at once.

## 2. An in-memory file system

Build a small file system that lives in memory, with absolute paths such as `/home/ana/notes.txt`.

- `mkdir(path)` makes a directory and every missing directory above it.
- `write(path, text)` creates or replaces a file, and `append(path, text)` adds to one; both make missing directories above it. `read(path)` returns a file's text.
- `ls(path)` lists a directory's entries in name order; for a file, it lists the file's own name.
- `delete(path)` removes a file, or a directory with everything below it. The root can't be deleted.
- A path that names a file where a directory is needed, or the other way around, is an error.

## 3. Snakes and ladders

Build the game for 2 to 4 players on a board of 100 squares.

- Players start off the board, at square 0, and take turns in order, each moving by one roll of a six-sided die.
- Landing on a snake's head moves the player down to its tail; landing on a ladder's foot moves the player up to its top. A move follows at most one snake or ladder.
- A roll that would go past 100 doesn't move the player.
- The first player to land exactly on 100 wins, and the game is over: no more turns.
- The board's snakes and ladders are given when the game is made; the die must be replaceable in tests.

## Every problem

Decide the facade yourself: the class and methods a caller uses. Say what's out of scope before you build.
