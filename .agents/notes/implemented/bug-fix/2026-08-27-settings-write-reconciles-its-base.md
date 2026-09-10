# Agent Note: A settings write reconciles its namespace base before rendering

Status: implemented

English | [中文](2026-08-27-settings-write-reconciles-its-base.zh.md)

## Problem

The file settings provider's write path could delete user data it never observed. `SettingsProvider` derived the stored section from the in-memory document at the front of the write queue; `persistSection` then re-read the disk under the writer lock and folded any unobserved external edit into the seam — but rendered that caller-derived section against the now-fresher text. The YAML leaf diff treats a key present on disk and absent from `section` as a removal, so an external edit adding a key to the namespace being written was deleted by the write (an unobserved edit adding a whole different namespace escaped this because the diff only touches the written namespace's path). The state after the write also diverged: disk held the caller's section, memory held the reconciled document, and the post-write commit published a section missing the external key.

The [settings write-path integrity note](../architecture/2026-07-30-settings-write-path-integrity.md) recorded the same-namespace racer as stay-last-write-wins, which is true only for writes that land after the fold; the unobserved-edit-lands-then-write case is not two writers racing but one write consuming a view the disk already superseded.

## Decision

`SettingsProvider` passes the caller's write intent itself — a `derive(base)` closure reproducing the merge/replace/mutate semantics — into the abstract `persist(ns, section, derive)`, and the file provider re-derives the stored section from the reconciled base after `reconcileFromDisk()` under the lock. `persist` returns the section actually stored, and the base adopts that returned value for the in-memory document, the revision bump, and the commit (re-resolving through the schema; an invalid folded value keeps last good and warns, matching `publish`'s reload policy).

This is not a three-way per-value merge: untouched keys of an external edit survive because the caller's intent is applied on top of the fresh base, and a key both sides changed resolves last-write-wins exactly as before. `replace({})` still deliberately resets the section; `mutate` ops apply against the reconciled base; `merge` folds. In-memory providers are unaffected by construction (their storage is the same document the base derived from) and keep the old `persist(ns, section)` body under the new signature, returning `section`.

## Alternatives considered

- **Merge the caller's section over the reconciled section at render time** — `mergeLayers(reconciled, section)` keeps external keys but cannot express `replace`'s reset semantics or `mutate`'s unset ops; the derivation closure keeps each mode's exact intent.
- **Re-render after `reconcileFromDisk` without re-deriving** — folding only protects namespaces the diff doesn't touch; the deleted same-namespace key is the defect, and publishing a `section` computed from stale memory would still be written over the fresh text.
- **Passing the base section alongside the section** — `persist(ns, previous, section)` makes the contract a three-way merge by another name; the closure keeps one derivation site, in the base, next to the merge rules.
- **Re-resolving the commit from `stored` only on conflict** — the commit always re-resolves for consistency with the disk state; a conditional path would publish a value differing from what a reload would derive.

## Consequences

An unobserved external edit that adds or changes a key in the namespace a write touches now survives the write; keys both sides changed still resolve to the later write. Every `SettingsProvider` subclass carries the extended `persist` signature (the Service Definition's contract updated in [the seam note](../architecture/2026-07-28-user-settings-seam.md)'s provider section). Same-namespace write-write races retain their last-write-wins outcome, so the write-path-integrity note's statement narrows from "same-namespace conflicts stay last-write-wins" to "per key, with untouched external keys folded in"; the cross-process lock, operation chain, and atomic write-back remain the integrity backbone.

## Testing

`packages/settings/settings-file/tests/watcher.spec.ts` adds a same-namespace fold case (external edit adds `fontSize` inside the written namespace before the write; disk and resolved value both keep it) beside the existing sibling-namespace fold case; it fails on the pre-fix render and passes after. The base-class suite and the file provider's local/concurrency suites cover the new signature and returned-section adoption.
