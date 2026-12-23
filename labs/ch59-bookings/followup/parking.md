# The interviewer's follow-up: charging spots

Open this only when your 90 minutes on the parking lot are up.

"Some of our compact spots now have chargers for electric cars." Add:

- a spot letter `E`: a compact spot with a charger;
- `SpotSize.EV`, for E spots: `freeSpots(SpotSize.EV)` counts them, and `freeSpots(SpotSize.COMPACT)` doesn't;
- `VehicleType.ELECTRIC_CAR`.

The rules:

- An electric car takes a free E spot if there is one (lowest level, then lowest spot). Otherwise it parks as a car does.
- Any other vehicle takes an E spot only when no other spot it fits is free. A motorcycle or a car fits an E spot, since it's compact; a truck doesn't.
- An electric car pays a car's fee (250 cents an hour, 2,000 a day). In an E spot, it also pays for charging: 300 cents for each started hour of its whole stay, with no daily cap. The first 15 minutes are still free, charging included. Every other vehicle pays as before, even in an E spot.

Commit your core build first, so you can measure how much the twist changed. Then copy the test in and run it:

```bash
cp followup/ParkingFollowUpTest.java src/test/java/parking/
mvn test -Dtest='parking/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
