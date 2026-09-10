# Agent Note: The raw session-log read runs on the per-id operation chain

Status: implemented

English | [中文](2026-08-27-session-raw-read-per-id-chain.zh.md)

## Problem

The JSONL backend's raw-artifact read (`readRaw`, the web session-log export path) read the physical file directly with a stat/readFile/stat stability loop, outside the per-id operation chain that serializes every other per-session operation. When a live session kept appending during the read — the export path flushes the session and then reads it, and a live session may append again before or during that read — the revision between the two stats kept changing, so the loop re-read the whole log each iteration until the writer went quiet. On an actively streaming session the read never converged and the export request held the file open, buffering and deflating bytes at ongoing-writer pace; on a large log each retry re-read the full artifact from disk. A caller-supplied signal aborted the loop, but export carries it from the HTTP request, so the failure surfaced only as the client giving up.

## Decision

`PersistenceCoordinator.exclusive(id, operation, signal)` exposes the existing per-id chain as a run-under-serialization primitive for backend-level helpers that bypass `loadStored`; the JSONL `readRaw` runs its stability loop through it. In-process appends (`appendLiveBatch`, `append`, repair, materialization) all serialize on the same chain, so while the raw read is held no in-process write can land between its stat and read calls — the loop converges in one pass even for a continuously-written live session, and the exported bytes are exactly the committed prefix at the read's chain position. Cross-process writers are outside the chain and can still defer the read; that case retains the existing stat-change retry loop and signal abort (the coordinator documents the same "continuous external writers may delay completion" stance for `prepare`).

## Alternatives considered

- **Leave `readRaw` outside the chain and bound the loop** (retry count or deadline): the loop would then fail loud against a busy live session instead of returning the artifact the export exists to serve; the chain fix removes the in-process source of the instability entirely.
- **Route `readRaw` through `loadStored`** — no: `loadStored` returns the parsed prefix and torn-tail marker, while `readRaw` must return the decoded artifact bytes verbatim (the export contract), and the coordinator's `loadStored` callers already run under the chain for precisely the same reason.
- **Make `readStableFile` public on the backend** — the primitive belongs where the chain lives; the coordinator is its only owner.

## Consequences

- `readRaw` on a live session now waits its turn behind any in-flight append — at most one write-behind batch — then reads once; the read is no longer a live-writer race beyond the chain.
- `PersistenceCoordinator` gains one public method used by the JSONL backend's raw read; in-memory and metadata-only paths are unchanged.
- The stability loop and its retry test remain: cross-process writers (and the mocked revision-change race) still exercise the retry path, and the loop still aborts on signal.
- The web export note now records that the per-session read is a chain-ordained read-boundary snapshot; the raw read is a snapshot at its chain position, still not one atomic tree snapshot.

## Testing

`packages/session/session-persistence-jsonl/tests/jsonl.spec.ts` gains a live-append regression: a session materialized through the live write path is flushed in a loop, the raw read is held mid-flight by a one-shot readFile gate, and a concurrent flush must not complete while the read is blocked (proving append/read serialization); after release, the read returns only complete records. The test fails on the pre-fix code (the append completes during the held read) and passes after. The existing revision-change retry test still passes, and the full session-persistence suites stay green.
