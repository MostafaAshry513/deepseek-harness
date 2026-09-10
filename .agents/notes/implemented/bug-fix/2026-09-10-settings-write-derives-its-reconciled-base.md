# Agent Note: A settings write derives its section from the reconciled base

Status: implemented

English | [中文](2026-09-10-settings-write-derives-its-reconciled-base.zh.md)

## Problem

A file settings write consumed a view of the document the disk had already superseded. `SettingsProvider.write` derived the namespace's next section from the cached document at the front of the namespace's write queue, then handed that section to `persist` ([`packages/settings/settings/src/index.ts`](../../../../packages/settings/settings/src/index.ts)). Under its writer lock, `FileSettingsProvider.persistSection` reconciled the on-disk text first — folding in an external edit still inside the watcher debounce window, one the watcher missed, or another process's write — but then rendered the queue-front section ([`packages/settings/settings-file/src/index.ts`](../../../../packages/settings/settings-file/src/index.ts)).

Both renderers write the namespace from the section they are given, and the YAML renderer's leaf diff treats a key that is present in the stored document and absent from that section as a removal. An external edit that added or changed a key **inside the namespace being written** was therefore deleted by the write. The state after the write diverged too: storage held the section the caller derived, while the reconciled document the seam had just published was overwritten by it.

An unobserved edit adding a *different* namespace escaped this, because the diff only touches the written namespace's path — which is why the fold case already covered by `watcher.spec.ts` passed.

## Decision

`persist(ns, section, derive)` receives the write's intent as a `derive(base)` closure beside the queue-front section, and returns the section it stored. `derive` is the one derivation site for all three modes: `merge` folds the patch over `base`, `replace` discards `base`, and `mutate` applies its ordered path ops to `base`.

The file provider passes `derive` down instead of the section it was handed, and calls it with the section of the document it reconciled under the writer lock, so the write reapplies its own intent to the freshest base. The service adopts the returned section for the in-memory document, the revision bump, and the commit, re-resolving it through the schema; a reconciled section that cannot satisfy its namespace schema keeps that namespace's last good value and warns, matching the policy `publish` already applies to an invalid stored section, because the bytes are already durable by then.

This is not a three-way per-value merge. Untouched keys of an external edit survive because the caller's intent is applied on top of the reconciled base, and a key both sides changed still resolves to the later write. `replace({})` still resets the namespace, and `mutate` ops apply against the reconciled base. Providers that store no external state keep today's body and return the section they were given.

## Alternatives considered

**Pass the reconciled base alongside the section.** `persist(ns, previous, section)` makes the contract a three-way merge by another name, and moves the merge rules to a second site away from the mode they implement.

**Merge the caller's section over the reconciled section at render time.** `mergeLayers(reconciled, section)` keeps external keys but cannot express `replace`'s reset or a `mutate` unset op.

**Re-render after `reconcileFromDisk` without re-deriving.** Folding only protects namespaces the diff does not touch; the deleted same-namespace key is the defect, and publishing a section computed from stale memory would still be written over the fresh text.

**Bound the reconcile retry or fail the write loud when the stored section is unrepresentable.** The write has already reached storage at that point, so a rejection would report failure for durable bytes; keeping the last good value is the policy the reload path already uses.

## Consequences

An unobserved external edit that adds or changes a key in the namespace a write touches now survives the write, in storage and in the seam. Keys both sides changed still resolve to the later write, and same-namespace write-write races keep their last-write-wins outcome, so this narrows rather than reverses the archived [settings write-path integrity note](../../archived/architecture/2026-07-30-settings-write-path-integrity.md).

Every `SettingsProvider` implementation carries the extended `persist` signature and returns its stored section; the shipped file provider is the only one that re-derives, and in-memory and test providers are unaffected by construction. Providers may now read [`SettingsProvider.section`](../../../../packages/settings/settings/src/index.ts), which widened from private to protected for the reconciled base.

The service resolves the stored section a second time only when it differs from the derived one, so a provider that stores exactly what it was given pays nothing.

## Testing

[`watcher.spec.ts`](../../../../packages/settings/settings-file/tests/watcher.spec.ts) adds two cases beside the existing sibling-namespace fold: an external edit adding a key inside the namespace the write touches (disk and resolved value both keep it), and an unobserved edit carrying a value the schema rejects (the write lands, and the namespace keeps its last good value). Both fail on the pre-fix render and pass after. The base-class suite plus every consumer settings suite covers the extended signature, and the selected scope holds the per-file 100% coverage gate on both changed source files.
