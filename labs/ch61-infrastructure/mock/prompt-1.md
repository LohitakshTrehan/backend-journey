# Sealed: problem 1, meeting rooms

Open this only when your 90-minute clock starts.

Build the room booking behind a company's calendar. The office has rooms, each with a name and a number of seats. A booking asks for a time range and a number of people; the system picks the room, or says no.

- Times are half-open ranges, `[start, end)`: a meeting ending at 10:00 and one starting at 10:00 don't clash.
- A booking gets the smallest room with enough seats that is free for the whole range; among rooms of the same size, the one whose name sorts first.
- A booking can be cancelled by its id, which frees the room at once.
- The system answers which bookings a room has on a given day, in time order.
- Many people book at once.

## Every problem

Decide the facade yourself: the class and methods a caller uses. Say what's out of scope before you build.
