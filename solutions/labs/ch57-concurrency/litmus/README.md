# Litmus tests for the ring's protocol

Small programs, in the ARMv8 (AArch64) and x86 assembly that herdtools7's `herd7` reads, for the
two places the ring buffer needs ordering. `herd7` checks each against the processor's formal
memory model and reports whether the outcome after `exists` is possible: `Sometimes` (allowed) or
`Never` (forbidden).

| Test | What it models | herd7 says |
| --- | --- | --- |
| `MP+plain` | Publishing a message with plain stores and loads, on ARM | Sometimes: the consumer can see the new tail and an old message |
| `MP+rel+acq` | The same with a store-release (`STLR`) of the tail and a load-acquire (`LDAR`) | Never |
| `LB+plain` | Reusing a slot with plain accesses, on ARM: the consumer reads the slot, then stores the head | Sometimes: the consumer can read the producer's next message |
| `LB+rel+acq` | The same with a store-release of the head and a load-acquire of it | Never |
| `LB+rel+ctrl` | The consumer's store-release of the head, but a plain load of it in the producer, which writes the slot only if head moved | Never: the branch on head is a control dependency, which ARM keeps in order, so ARM can't show this bug. Java's memory model still requires the acquire, and the JIT may rely on it |
| `MP+x86`, `LB+x86` | Both shapes on x86, plain moves | Never: x86 keeps stores in order and loads in order, so these bugs hide there |

To run them: install herdtools7 with `opam install herdtools7` (it needs OCaml's `opam`:
`brew install opam`, then `opam init`), then `herd7 MP+plain.litmus` in this folder.
