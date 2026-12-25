# 18 · Encoding and schema evolution

Every message your code writes will be read by code written before it or after it. You'll take Chapter 10's protobuf schema apart byte by byte, change it so that old clients keep working, and build the checker that tells a safe change from a breaking one.

## You already ship to old clients

A single-page app stays open in a browser tab for days. When you deploy a new API, yesterday's JavaScript calls it, and when you deploy new JavaScript, it may meet yesterday's API on a server that hasn't been updated yet. The backend has the same problem everywhere, and it has two halves, as in Chapter 5's migrations: backward compatibility, where new code reads what old code wrote, and forward compatibility, where old code reads what new code wrote (Ref: DDIA: chapter 4 page 112). Backward compatibility is usually the easy half, since new code knows every older format; forward compatibility asks old code to cope with fields it has never seen. Both are about bytes. Turning a value in memory into bytes is called encoding, as `JSON.stringify` does, and `JSON.parse` decodes. A schema lists the fields those bytes may hold, with their types. Schema evolution is changing that list while old readers and writers are still running.

| Where it happens | Old writer, new reader | New writer, old reader |
| --- | --- | --- |
| A rolling deploy, one copy at a time, of Chapter 13's three copies | A cached note or a queued job, written by an old copy and read by a new one | And the other way round, for a few minutes |
| A browser tab or a mobile app | An old app's request reaches a new server | A new server's answer reaches an old app, for weeks |
| A job queue, as in Chapter 9 | A job queued before the deploy, run after it | A job queued by a new copy, run by an old worker |
| A database | A row written years ago, read today | A row written by new code, read and rewritten by old code still running |

The last row lasts longest, because data outlives code (Ref: DDIA: chapter 4 page 130). You can replace every server in minutes; the bytes already stored stay in their old shape until something rewrites them.

## Text formats and their quiet problems

JSON is readable and everywhere, and that's why Chapter 10's REST API uses it. But it leaves out a lot (Ref: DDIA: chapter 4 page 114-115). JSON has numbers, but no integers: a parser that uses doubles, as JavaScript does, silently rounds many integers above 2^53. Twitter's API sent each tweet's 64-bit id twice, as a number and as a string, for that reason, and ProtoJSON, the standard way to write a protobuf message as JSON, writes every 64-bit integer as a string. JSON has no bytes either, so binary data goes in as Base64, a third bigger. And nothing in the data says what it should contain, so each reader checks for itself, or trusts a schema kept elsewhere, such as Chapter 10's OpenAPI file.

Language-specific formats, such as Java's serialization or Python's `pickle`, are worse: they tie the data to one language, and decoding them can run arbitrary code (Ref: DDIA: chapter 4 page 113-114). The bytes say which class to build or which function to call, so whoever wrote them chooses what your program runs. Their one strength is convenience: they save and restore a program's own objects with almost no code.

Binary formats with a schema answer all of this, and they are smaller. The schema, such as Chapter 10's `.proto` file, gives every field a name and a type, and the reader decodes with it. The price is that nobody can read the bytes without the schema and a tool: `curl` and the browser's network tab show noise. Encoding one small record, a user with a name, a favorite number and a list of interests, in each format shows the difference (Ref: DDIA: chapter 4 page 115-122). Thrift, a format from Facebook much like protobuf, also numbers its fields. It has two encodings. BinaryProtocol writes every integer at its full size, which is simple. CompactProtocol writes small integers in fewer bytes, as protobuf does. Thrift's strengths and limits are protobuf's, so the choice mostly follows the RPC framework a team already runs, Thrift's own or gRPC. The JSON and Protocol Buffers sizes were measured again for this chapter, and the other four are DDIA's:

| Format | Bytes for the same record |
| --- | --- |
| JSON, without whitespace | 81 |
| MessagePack, a binary JSON | 66 |
| Thrift, BinaryProtocol | 59 |
| Thrift, CompactProtocol | 34 |
| Protocol Buffers | 33 |
| Avro | 32 |

MessagePack is JSON's objects, lists, strings and numbers, packed into bytes. It needs no schema, so it can carry any JSON value as it is. But it saves little, because it still spells out every field name in every record. Thrift, Protocol Buffers and Avro save more by leaving the names in the schema.

## Protobuf on the wire

A protobuf message is a list of fields. Each field starts with a tag, which has nothing to do with a note's tags. It's one number that holds two: `field_number << 3 | wire_type` moves the field number up by 3 bits, and puts the wire type in the gap. The tag is written as a varint, a variable-length integer, so that small numbers take fewer bytes. A varint holds 7 bits per byte, the low bits first, with the top bit set on every byte but the last. The wire type says how the value is laid out, and that's all a reader needs to skip a field it doesn't know:

| Wire type | Number | Used for | Layout |
| --- | --- | --- | --- |
| `VARINT` | 0 | `int32`, `int64`, `uint32`, `uint64`, `sint32`, `sint64`, `bool`, enums | One varint |
| `I64` | 1 | `fixed64`, `sfixed64`, `double` | 8 bytes, lowest byte first (little-endian) |
| `LEN` | 2 | `string`, `bytes`, messages, packed repeated numbers | A varint length, then the bytes |
| `I32` | 5 | `fixed32`, `sfixed32`, `float` | 4 bytes, lowest byte first (little-endian) |

JavaScript has one number type, and protobuf has many. The `uint` types hold no negative numbers, the `sint` types write negative ones in a way of their own (Hard problem 5), and the `fixed` types always take 4 or 8 bytes. Wire types 3 and 4 marked the start and end of groups, an old way to nest one message in another. They're deprecated, and your decoder refuses them, but a full parser must still skip them, because newer versions of the protobuf language can write a message that way. Field numbers run from 1 to 536,870,911, which is 2^29 - 1, and 19,000 to 19,999 are reserved for protobuf itself. This is a note from Chapter 10's schema, as this chapter's lab prints it with your decoder:

```text
34 bytes: 0a 07 6e 6f 74 65 73 2f 31 12 07 45 6e 67 69 6e 65 73 22 02 64 62 22 02 67 6f 2a 06 08 80 a4 a7 da 06
field 1, Len, 7 bytes: "notes/1"
field 2, Len, 7 bytes: "Engines"
field 4, Len, 2 bytes: "db"
field 4, Len, 2 bytes: "go"
field 5, Len, 6 bytes, a message?
  field 1, Varint: 1800000000
```

`0a` is field 1 with wire type 2: `1 << 3 | 2` is 10. The `07` after it is the length, and the next 7 bytes are the letters of `notes/1`. Your decoder has no schema, so it can't tell text from a message: both are `LEN` fields. That's why the program guesses, and prints `a message?`. Inside that one, field 1 is the time in seconds since 1970. A repeated string or message is the same field number again, once per element, while repeated numbers are packed into one `LEN` field. A message inside a message, such as the `Timestamp` in field 5, is a `LEN` field whose bytes are another message. The field names, `name`, `title` and `tags`, appear nowhere. Compact JSON with the same fields takes 91 bytes.

A number above 127 needs more than one byte. Drag **Number** past 127 and past 16,383, where a byte is added. Then press **The note's time**, and find its bytes at the end of the dump above.

![A varint spends one bit of each byte on 'more to come'](../images/ch18-varint.png)

*[Click here to play with this interaction](../assets/ch18-varint/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#27c243af-1e6e).*

Two rules follow from the bytes. A name never travels, so renaming a field can't break a binary reader. A number is the only identity a field has, so changing it, or reusing a deleted one, makes old bytes mean something else (Ref: DDIA: chapter 4 page 120-121). JSON is different: in ProtoJSON the key of a field is its JSON name, by default its name in lowerCamelCase, so `tag_details` becomes `tagDetails`, unless `json_name` sets another.

Try **Rename** and **Renumber**: each breaks the reader that the other one spares. **Reuse the number** is worse: the binary reader gets a wrong value and no error.

![Binary finds a field by its number, JSON by its name](../images/ch18-number-or-name.png)

*[Click here to play with this interaction](../assets/ch18-number-or-name/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#27c243af-1e6e).*

## Rules for changing a schema

Each change is safe or not three times over: for binary readers, for JSON readers, and for code generated from the schema. Generated code is what protobuf's compiler, `protoc`, writes from a `.proto` file: in Go, a struct for each message, with methods such as `GetTitle()`. You haven't met it yet, because Chapter 10's server read its `.proto` file as it started. The protobuf docs list the binary and JSON rules. AIP-180, one of the Google API rules from Chapter 10, adds the third, for public APIs.

Three more terms are in the table. A field's default is what a reader gets when the bytes don't hold the field: an empty string, 0, `false` or an empty list. Unless the field is marked `optional`, the reader can't tell that from a `false` somebody set. To reserve a number, you write a line such as `reserved 7;` in the message, and the compiler then refuses any later field that uses it. A `oneof` is a group of fields of which at most one can be set. These are the rules:

| Change | Binary | ProtoJSON | Generated code |
| --- | --- | --- | --- |
| Add a field with a new number | Safe: old readers skip it, new readers see its default | Safe, if old readers ignore unknown keys | Safe |
| Delete a field | Safe, if nothing reuses its number: reserve it | Breaks: a client that still sends it gets a parse error | Breaks code that uses it |
| Rename a field | Safe: names never travel | Breaks, unless `json_name` keeps the old name | Breaks: `GetTitle()` is gone |
| `int32` to `int64` | Compatible, but old readers truncate big values | ProtoJSON parsers read both, though old ones reject big values with a parse error. Plain JavaScript now gets a string, `"5"`, where it had the number 5 | Breaks |
| `int32` to `bool` or an enum | Compatible: all are varints | Breaks: JSON writes `true`, or the value's name | Breaks |
| `string` to `bytes` | Compatible, while the bytes are valid UTF-8 | Breaks: JSON sends bytes as Base64 | Breaks |
| Singular to repeated | Compatible for strings, bytes and messages: old readers keep the last value, or merge the messages | Breaks: a value becomes an array | Breaks |
| Add an enum value | Safe: old readers keep its number | An old reader fails on the new name, unless it's set to ignore what it doesn't know | Safe, unless the code must handle every value |
| Move a field into a `oneof` that exists | Breaks: a message with two of its fields set keeps only the last | Breaks: such a message is a parse error | Breaks |
| Reuse a deleted field's number | Breaks: old bytes mean something else | Unaffected: JSON uses names | Compiles, which is the danger |

A common tool for checking this is `buf breaking`, a command of buf, an open-source toolkit for `.proto` files. It compares a schema with its last version, and has a category for each level. `WIRE` checks binary only, and `WIRE_JSON` adds JSON, which buf recommends as a minimum. `FILE`, the strictest and the default, also protects generated code. A fourth, `PACKAGE`, does the same, but lets a message move to another file of its package.

The checker you'll build in the lab is smaller than buf. A type change passes only if the protobuf docs call it safe, or compatible, for both binary and ProtoJSON readers, so `bool`, enums and `bytes` each stand alone. It also reports deleted fields and messages, fields that moved to another number, changed JSON names, and changed cardinality, which here means whether a field holds one value or a list.

It differs from `WIRE_JSON` both ways. It accepts `int32` to `int64`, which ProtoJSON's docs allow for values that fit. Buf refuses that one, because JSON then carries a string instead of a number. It accepts a field deleted with only its number reserved, where buf wants the name reserved too, because JSON goes by names. It accepts a rename that keeps the JSON name. Buf reports that one, because a ProtoJSON parser takes a field's name in the `.proto` file as well as its JSON name, so a client may be sending the old one. Protobuf's text format, a readable form for configuration files and tests, uses that name too. Your checker also skips enum values, oneofs and the services' calls, which buf checks. And it doesn't notice when a new version drops a `reserved` line, after which the number can be reused; buf does.

In the other direction, yours reports a field moved to another enum with the same short name, such as from `Note.Color` to a top-level `Color`. `WIRE_JSON` accepts that when the new enum keeps every value of the old one. And yours reports a deleted message, which `WIRE_JSON` allows, since bytes don't name their message. One type does: `google.protobuf.Any`, a wrapper for a message of any kind, stores its name, so renaming a message breaks every stored `Any` of it.

## The round trip through old code

Adding a field is safe for an old reader, as long as that reader doesn't write the message back. If it does, there's a trap (Ref: DDIA: chapter 4 page 129-130, Figure 4-7). Old code reads a record that new code wrote, changes one field, and writes it back. If the old code decoded into its own objects and encoded those, every field it didn't know is gone.

![Binary keeps what an old client cannot read; JSON loses it](../images/ch18-round-trip.png)

Protobuf's binary format avoids this by keeping unknown fields. In Go, encoding is called marshaling, and decoding unmarshaling. `proto.Unmarshal` stores the bytes of fields it doesn't know, and `proto.Marshal` writes them back. ProtoJSON can't. A binary reader can keep an unknown field because its bytes carry a number and a wire type, so they can be written back exactly; an unknown JSON key has only a name, with no number or type to store it under. The protobuf docs say that serializing to JSON loses unknown fields, and Go's `protojson.Unmarshal` refuses a key it doesn't know unless you set `DiscardUnknown`. So the binary path survives an old client, and the JSON path either fails or loses data. Plain JavaScript can escape this: `JSON.parse` keeps every key, and a body made from `{ ...note, title }` sends them all back. The loss comes from decoding into a type with fixed fields, as a Go struct, a Java class or a protobuf message has. A JavaScript client that copies only the fields it knows into its state loses the rest in the same way. Go's `protojson` also adds random spaces to its output on purpose, which can change from one build of your program to the next, so that nobody compares its bytes.

## Avro: names instead of numbers

Avro comes from Hadoop, a system that stores and processes huge files across many machines. It has no field numbers at all. Its schema is written in JSON, and one field of it looks like `{"name": "pinned", "type": "boolean", "default": false}`. A record is just its values, in the schema's order, with nothing to mark where a field starts. That's why it's the smallest in the table above, and why a reader needs the exact schema the data was written with (Ref: DDIA: chapter 4 page 122-127). Avro calls it the writer's schema, and the code reading it has its own, the reader's schema. Avro resolves the two by field name: a field only the reader knows takes its default, and a field only the writer knows is skipped. So in Avro, a field you add or remove must have a default value. Add `pinned` without one, and code with the new schema fails on every old note, because nothing says what to fill in. Renaming a field breaks the match too, unless the reader's schema lists the old name as an alias and the library supports aliases.

Here is a note in Avro, read by code whose schema has other fields, in another order. Avro doubles a whole number before it writes it as a varint, so `0e`, which is 14, is a length of 7. Switch to **With the reader's alone** to see what goes wrong when the writer's schema is missing.

![The writer's schema cuts the bytes; the reader's picks by name](../images/ch18-avro-schemas.png)

*[Click here to play with this interaction](../assets/ch18-avro-schemas/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#27c243af-1e6e).*

The writer's schema has to reach the reader somehow. A file stores it once at the start. In Kafka, one of Chapter 9's brokers, a whole schema would often outweigh the message, so each message usually starts with a short schema id instead. A schema registry is a separate service that keeps every version of each schema. The reader asks it for the schema with that id, and remembers the answer. A registry can also refuse a new version that breaks its compatibility rules, before anyone writes with it. Protobuf needs none of this, because each field carries its number and wire type, and that is the trade: a few bytes per field, against a registry that every writer and reader depends on. Avro wins for big files of similar records, where one schema at the top serves millions of them. It also suits schemas that a program makes, such as one per database table, because nobody has to assign numbers (Ref: DDIA: chapter 4 page 126-127).

## Three ways data flows

Data moves between processes in three ways, and you have met all three already (Ref: DDIA: chapter 4 page 128-139):

| Dataflow | Who must stay compatible | In this book |
| --- | --- | --- |
| Through a database | Every version that ever wrote a row, and every version that reads it | Chapter 6's migration added `owner_id` as a column that can be null, so older notes still read, with no owner |
| Through services | Every client version still running, against every server version | Chapter 10's `notes.v1` package: the major version AIP-185 asks for |
| Through messages | Producers and consumers, deployed at different times | Chapter 9's jobs, queued by one version and run by another |

Each way has its price. Sharing a database is the simplest, but a change to a table must suit every program that reads it. A service hides its tables behind an API, but its caller waits for the answer, and fails when the service is down. A message can wait in the broker until its reader is up, but the sender gets no answer (Ref: DDIA: chapter 4 page 137).

They also differ in who can be updated first. With a service you control, update every server, then the clients: requests need only backward compatibility, and answers only forward compatibility (Ref: DDIA: chapter 4 page 136). A database or a queue has no such order. Old and new code read each other's rows and messages during a deploy, so they need both.

A major version, such as `v1` becoming `v2`, is the escape hatch when a change can't be compatible. Both versions then run side by side until the last client moves, so it's expensive, and the rules above exist to make it rare.

## Read alongside

**Core, this week:**

- **DDIA** chapter 4, section "Formats for Encoding Data", page 112-128: "Language-Specific Formats", "JSON, XML, and Binary Variants", "Thrift and Protocol Buffers", "Avro" and "The Merits of Schemas". Then section "Modes of Dataflow", subsection "Dataflow Through Databases", page 129-131.
- **Jordan has no life** (YouTube): [Data Serialization Frameworks](https://www.youtube.com/watch?v=E7Gk8etqkgU), first met in Chapter 10.
- **AlgoMaster** API Design: [Protocol Buffers](https://algomaster.io/learn/api-design/protocol-buffers), [Schema Evolution](https://algomaster.io/learn/api-design/schema-evolution) and [Backward-Compatible API Design](https://algomaster.io/learn/api-design/backward-compatible-api-design). Kafka: [Serialization Formats: JSON, Avro, and Protobuf](https://algomaster.io/learn/kafka/serialization-formats-json-avro-and-protobuf) and [Schema Evolution and Compatibility](https://algomaster.io/learn/kafka/schema-evolution-and-compatibility).
- **Free:** the protobuf docs on the [encoding](https://protobuf.dev/programming-guides/encoding/), on updating a message type in the [proto3 language guide](https://protobuf.dev/programming-guides/proto3/), and on the [ProtoJSON format](https://protobuf.dev/programming-guides/json/).

**Go deeper:**

- **DDIA** chapter 4, section "Modes of Dataflow", subsections "Dataflow Through Services: REST and RPC", page 131-136, and "Message-Passing Dataflow", page 136-139.
- **AlgoMaster** API Design: [API Versioning Strategies](https://algomaster.io/learn/api-design/api-versioning-strategies) and [REST vs gRPC vs Thrift for Microservices](https://algomaster.io/learn/api-design/rest-vs-grpc-vs-thrift-for-microservices). Kafka: [Schema Registry Concepts](https://algomaster.io/learn/kafka/schema-registry-concepts) and [Event Versioning and Contract Evolution](https://algomaster.io/learn/kafka/event-versioning-and-contract-evolution). Microservices: [gRPC and Protocol Buffers](https://algomaster.io/learn/microservices/grpc-and-protocol-buffers). Computer Networks: [gRPC and Protocol Buffers](https://algomaster.io/learn/computer-networks/grpc-and-protobuf). System Design: [Schema Migrations](https://algomaster.io/learn/system-design/schema-migrations). Go: [JSON with Structs](https://algomaster.io/learn/go/json-with-structs), [Struct Tags for JSON](https://algomaster.io/learn/go/struct-tags-json) and [gob Encoding](https://algomaster.io/learn/go/gob-encoding), Go's own language-specific format.
- **Free:** Martin Kleppmann's [Schema evolution in Avro, Protocol Buffers and Thrift](https://martin.kleppmann.com/2012/12/05/schema-evolution-in-avro-protocol-buffers-thrift.html). The protobuf [Proto Best Practices](https://protobuf.dev/best-practices/dos-donts/). Google's [AIP-180: Backwards compatibility](https://google.aip.dev/180) and [AIP-185: API Versioning](https://google.aip.dev/185). Buf's [Detecting breaking changes](https://buf.build/docs/breaking/) and its [rules and categories](https://buf.build/docs/breaking/rules/). The [Avro specification](https://avro.apache.org/docs/1.12.0/specification/), on schema resolution. [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259), JSON's own spec, on numbers. Go's [protowire](https://pkg.go.dev/google.golang.org/protobuf/encoding/protowire) and [protojson](https://pkg.go.dev/google.golang.org/protobuf/encoding/protojson) packages, and [protocompile](https://pkg.go.dev/github.com/bufbuild/protocompile), which compiles `.proto` files in Go.

## Lab

This lab stands alone, in Go. From the repo root:

```bash
cd labs/ch18-schema-evolution
go test ./...
```

The folder is a Go module, `evolution`. It compiles `.proto` files inside the tests with protocompile, so you don't need `protoc`:

- `schema.go`, which loads and compiles a `.proto` file; complete
- `wire.go` and `check.go`, the starters
- `old/notes.proto`, Chapter 10's schema, unchanged; and `new/notes.proto`, a copy for you to change
- `wire_test.go`, `check_test.go`, `evolve_test.go` and `helpers_test.go`, the 14 tests
- `cmd/wire`, which prints a note's bytes and fields, and `cmd/check`, which compares two schemas with your `Check`

All 14 tests fail. The tests build messages from the `.proto` files at run time, so editing `new/notes.proto` is all it takes to test a new schema.

### Step 1: read the wire

Write `Decode` in `wire.go`. It splits an encoded message into its fields, with no schema. The starter lists the rules, and the tests check every wire type, bad input, and agreement with Go's own `protowire` package on random messages, both whole and cut short after every byte. Run `go test -run Decode ./...`, then look at a note:

```bash
go run ./cmd/wire
```

### Step 2: the checker

Write `Check` in `check.go`. It gets each schema as a descriptor: the compiled `.proto` file as Go values that code can walk, from its messages to their fields, and to each field's number, type and name. A map field, such as `map<string, int32>`, is really a repeated message with a key and a value, so the compiler makes a hidden message for it. This is the starter's comment, with the rules in the order to apply them:

```go
// Check compares the old version of a schema with the new one, and returns every change that breaks
// compatibility, in the order the old schema declares its messages and fields. A message is matched
// by its full name, and a field by its number: the number is what travels on the wire.
//
// TODO: write it. For each message of the old schema (messages(old) lists them, nested ones too),
// find the new message with the same full name. If there is none, report DeletedMessage. Otherwise,
// for each old field, find the new field with the same number (Fields().ByNumber), and report the
// first of these that applies, if any:
//  1. There is none, and the number isn't in the new message's ReservedRanges(), or the field moved:
//     a new field under another number has its JSON name (Fields().ByJSONName): DeletedField.
//  2. Its type is in another group: ChangedType. Types in one group read each other's values, in
//     binary and in JSON, as long as each value fits: int32, int64, uint32 and uint64; sint32 and
//     sint64; fixed32 and sfixed32; fixed64 and sfixed64. Bool, string, bytes, float and double
//     each go only with themselves, an enum or a message only with the same one (compare full
//     names), and a map only with a map whose keys and values are in the same groups.
//  3. IsList() changed: ChangedCardinality.
//  4. JSONName() changed: ChangedJSONName.
func Check(old, new protoreflect.FileDescriptor) []Problem {
	return nil
}
```

Run `go test -run Check ./...`. Then compare the two schemas, which are still the same:

```bash
go run ./cmd/check old/notes.proto new/notes.proto
```

It prints `no breaking changes`.

### Step 3: evolve the schema

Change `new/notes.proto`. The change list is at the top of its `Note`:

```protobuf
// The numbers are each field's tag on the wire. Never reuse or renumber one (Chapter 18).
//
// TODO, Chapter 18: change this schema so that it does these four things, and old clients, binary and
// JSON, keep working. The tests look for these exact names.
//   1. A note can be pinned: a bool named pinned.
//   2. The code calls the title "headline" now: rename the field to headline, but JSON clients
//      still send and receive "title".
//   3. Each tag gets a color: a new message Tag, with strings name and color, and a repeated field
//      tag_details of Tags. Clients that only know tag names must still find them where they were.
//   4. Nothing else changes.
message Note {
```

Three tests read old data with your schema, and data written with your schema with Chapter 10's, in binary and in JSON. The binary test also lets an old client edit a new note and write it back, and checks that `pinned` and `tag_details` survive. The last test runs your `Check` on your own schema, and compares the rest of the file with Chapter 10's, since nothing else may change. Then look at what an old client skips:

```bash
go run ./cmd/wire new
```

### Step 4: everything

```bash
go vet ./...
go test -race ./...
```

All 14 tests pass.

<details><summary>Hint 1: reading a varint</summary>

Keep a `uint64` and a shift. For each byte, OR its low 7 bits, `b & 0x7f`, into the value at the shift, and add 7 to the shift. Stop at the first byte below `0x80`. Count the bytes as you go: running out of input is `ErrTruncated`, and a 10th byte above 1 is `ErrInvalid`.

</details>

<details><summary>Hint 2: comparing two descriptors</summary>

`messages(fd)` lists every message, nested ones too, but not the hidden entry message behind a map field. Index the new schema's messages by `FullName()`. For each old field, `newMessage.Fields().ByNumber(oldField.Number())` finds its successor, or returns `nil`. `newMessage.ReservedRanges().Has(number)` says whether a deleted number is reserved, and `newMessage.Fields().ByJSONName(oldField.JSONName())` whether the field only moved to another number. For a message or enum field, compare `Message().FullName()` or `Enum().FullName()`, not only `Kind()`, and for a map, the groups of `MapKey()` and `MapValue()`.

</details>

<details><summary>Hint 3: renaming without breaking JSON</summary>

`string headline = 2 [json_name = "title"];` changes the name your code uses and keeps the one JSON clients send. For the colors, keep `repeated string tags = 4;` as it is, and add the new field under a new number: old clients still find the names where they always were.

</details>

## Break it

1. **Rename without `json_name`.** Make it `string headline = 2;`. The JSON test fails with `the new schema can't read an old client's JSON` and a message that ends `unknown field "title"`, and `go run ./cmd/check old/notes.proto new/notes.proto` prints `notes.v1.Note.title = 2: changed JSON name`. Binary clients are fine; JSON clients broke. Even with `json_name`, AIP-180 would not allow this rename in a public API, because generated code changes.
2. **Reuse a number.** Delete `update_time = 6` and add `string color = 6;`. Reading an old note now fails with `proto: field notes.v1.Note.color contains invalid UTF-8`: the old timestamp's bytes arrive as a string. The checker prints `notes.v1.Note.update_time = 6: changed type`. With a `bool` instead of a `string`, Go doesn't even fail. The old bytes are a `LEN` field and a `bool` is a `VARINT`, so it sets them aside as an unknown field, and the new field reads `false`.
3. **A strict JSON client.** In `TestJSONClients`, read the new JSON with plain `protojson.Unmarshal`, without `DiscardUnknown`. It fails with `an old JSON client can't read the new JSON` and a message that ends `unknown field "pinned"`, or `"tagDetails"` if you declared `tag_details` first. Every field you add breaks a client like this.
4. **Trust the length.** In `Decode`, take a `LEN` field's bytes without checking that they fit. The bad-input test panics: `runtime error: slice bounds out of range [:6] with capacity 2`. A decoder reads data from strangers, so every length it's given is a claim to check.

## Check

**1. Why can a protobuf field be renamed but never renumbered?**

<details><summary>Answer</summary>

The bytes carry the number and never the name. A renamed field reads the same old bytes, as long as only binary readers are involved. A renumbered field is, to every reader, a deleted field plus a new one: old bytes under the old number become unknown to new code, and new bytes under the new number become unknown to old code. JSON and generated code are another matter, since both use the name.

</details>

**2. An old client reads a note as JSON, changes its title and sends the whole note back as JSON. What happens to `pinned`, and why doesn't the binary path lose it?**

<details><summary>Answer</summary>

A JSON client that decodes into a fixed type either fails on the unknown key, with Go's default `protojson`, or skips it, with `DiscardUnknown`; either way its copy has no `pinned`, so the note it sends back has none. That's the round trip through old code from this chapter's diagram (Ref: DDIA: chapter 4 page 129-130). A binary client keeps the bytes of fields it doesn't know and writes them back unchanged. To keep JSON safe, have clients send only the fields they changed, as a PATCH with a field mask, the list of fields to change, does (AIP-134).

</details>

**3. You change `int32 count = 3` to `int64 count = 3`. When is it safe, and what does an old reader do with a count of 2^40?**

<details><summary>Answer</summary>

The bytes are compatible: both are varints, and new code reads old values exactly. An old binary reader truncates a value that doesn't fit, so 2^40 becomes 0, its low 32 bits, and an old JSON reader rejects it with a parse error. ProtoJSON also writes an `int64` as a string, so JavaScript that reads the answer with `JSON.parse` gets `"5"` where it had 5, and `count + 1` becomes `"51"`. It's safe only if you deploy every reader first and write large values afterwards, which you can manage inside one organization. AIP-180 forbids it in public APIs anyway, because the generated code's type changes.

</details>

**4. Avro has no field numbers. How does an Avro reader match the writer's fields, and what must a field you add have?**

<details><summary>Answer</summary>

By name, using two schemas: the writer's, which must travel with the data or be found in a registry, and the reader's own. A field the reader has and the writer didn't takes the reader's default, so a new field needs a default for new readers to read old data. Removing a field needs a default too, for old readers to read new data.

</details>

**5. Every client now reads `tag_details`. When can `repeated string tags = 4` be deleted, and what must the schema say afterwards?**

<details><summary>Answer</summary>

Only when nothing reads it: no client still running, no old app on someone's phone, and no stored bytes that a reader will expect to find it in, since data outlives code. Then delete it and write `reserved 4;` and `reserved "tags";`, so no later field can take the number or the name. A `json_name` could still reuse "tags", since reserved names don't cover it, so a reviewer has to catch that.

</details>

## Hard problems

**1. Run `buf breaking`.** Install buf (`brew install bufbuild/buf/buf`), put both versions of the schema in a git repository, and run `buf breaking` against the old commit with the `WIRE`, `WIRE_JSON` and `FILE` categories. The category goes in a `buf.yaml` file: `version: v2`, then `use: [WIRE_JSON]` under `breaking:`. After that, `buf breaking --against '.git#branch=main'` compares your files with that branch's last commit. Done when your write-up lists, for each category, what buf reports on your schema and on Break it 1 and 2, and explains each finding that your `Check` misses or adds.

**2. The same evolution in Avro.** Describe the v1 note in an Avro schema and write records with a Go Avro library, such as `github.com/twmb/avro`. Then evolve it as in Step 3. Done when tests read v1 records with the v2 schema and v2 records with the v1 schema, and a third test shows a field added without a default breaking one direction.

**3. Version a job.** Chapter 9's import jobs are Redis hashes whose payload is JSON, and the stream carries their ids. Add a field to the job, say a priority, so that an old worker still running during a deploy handles new jobs, and a new worker handles old ones still in the stream. Done when a test runs both workers against one stream holding jobs of both versions, and every job finishes.

**4. Store protobuf in Postgres.** Keep notes as protobuf bytes in a `bytea` column, Postgres's type for raw bytes (Chapter 6), written by the v1 schema, and read them with v2. Then plan the removal of `tags`, field 4, over as many releases as it takes. Done when a test reads v1 rows with v2 code and back, and your write-up lists each release, what it writes and reads, and how to roll each one back.

**5. Why is -1 ten bytes?** As an `int32`, -1 encodes as 10 bytes; as an `sint32`, it's 1 byte. Explain both, and say when each type is the better choice. Done when you've printed both encodings of -1 with `protowire`, and your write-up explains each byte.

<details><summary>Answer</summary>

Computers store negative numbers in two's complement, a form in which the top bit is 1 and -1 is all ones. An `int32` is widened to 64 bits before it's written, and the new upper bits copy its top bit, which is called sign extension. So -1 is 64 one-bits, and a varint carries 7 bits per byte: 10 bytes. Encoding it as 64 bits keeps it compatible with `int64`. An `sint32` first applies zigzag encoding, which maps 0, -1, 1, -2 to 0, 1, 2, 3, so small negative numbers become small varints: -1 is 1, one byte. Use `sint32` for fields that are often negative, and `int32` for those that are rarely negative. The two aren't compatible with each other, so the choice is made once.

</details>

## Write-up

In `notes/ch18.md`, decode one message by hand: pick a note, write its bytes from `cmd/wire`, and label each one. Then write the rule you'd give your team for changing a `.proto` file, with one example of a change that is safe for binary readers and breaks JSON ones.

## At work

For an API or a message format your team owns:

1. Find where its schema lives: `.proto` files, an OpenAPI spec, a JSON schema, or only the code.
2. Find what stops a breaking change: a tool like `buf breaking` in CI, a review rule, or nothing.
3. Find its oldest client still running, and how long a stored message or row stays in its original encoding.
4. Ask its owners about the last breaking change that shipped, and how it was found.

Log what you found, without system names.
