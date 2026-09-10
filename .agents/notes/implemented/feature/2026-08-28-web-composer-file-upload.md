# Agent Note: The web composer gains a file-upload action

Status: implemented

English | [中文](2026-08-28-web-composer-file-upload.zh.md)

## Problem

The web GUI could hand images to the model (the draft-image pipeline) but had no way to give the agent a non-image file: a user on a remote/headless deployment had to paste content into the composer or find another transfer route. The input bar had no file upload, and the API surface had no browser-reachable write beyond namespaced settings.

## Decision

Add one composer action `conversation.input.upload` (single seat, `session-maybe` scope, next to the images seat in `conversation.composer.bar`). Clicking it picks one file in the browser; the file is base64-encoded client-side and handed to a new gateway RPC `host.uploadFile({ name, data })`. The Host writes the decoded bytes into its working directory — the same root it persists sessions and runs tools in — resolving the name against `defaults.cwd` after a zod refine that accepts only a single non-blank path segment (no separators, no `.`/`..`), so no browser payload selects an arbitrary filesystem target. The decoded payload is bounded at 32 MiB, and the client mirrors the limit for an early friendly failure. On success the client queues one user message naming the written absolute path, so the agent sees the file without a manual paste; a failed write or prompt surfaces through the action's error state, never through a raw host error.

An injected opener/capability stance is untouched: `host.uploadFile` is a plain write RPC under the same prefix-wide loopback trust fence as every other `/api` method, and writes are confined to the host cwd.

## Alternatives considered

- **A dedicated HTTP `/api/upload` streaming route** — rejected for now: the existing fetch carrier already gives resource limits and the prefix-wide trust fence; a second body-reading path would duplicate timeout/abort handling.
- **Message-attachment transport for arbitrary files** — rejected: the image pipeline is model-visible image content; non-image bytes would need a new content type and model support, while the file's purpose here is to land on the host filesystem where the agent's own tools read it.
- **Letting the browser supply a target path** — rejected as the write-side mirror of the openDocument rule: the host owns the folder, and the name-only payload cannot address outside it.

## Consequences

- The composer gains one visible upload action; one uploaded file lands in the host working directory and one queued user message names it.
- `RpcMethodMap`, the host schema refine, the fetch carrier route, the fixture API, and the runtime `workspaces.uploadFile` all carry the new method; existing surfaces are unchanged (a seat declared as empty renders nothing).
- Uploads are bounded (32 MiB decoded) and name-safe (single segment); overwrite semantics apply on name collision (deterministic re-upload).

## Testing

`api-proxy-workspace.spec.ts` covers the host write (decoded bytes on disk), the empty-payload refusal, and abort-without-write; `fetch-carrier.spec.ts` round-trips the wire form and asserts a path-like name is rejected as `bad-request` before the handler runs; `workspaces-service.client.spec.ts` covers the runtime verb (success and host rejection); `upload-button.client.spec.tsx` drives the component (render, base64 handoff, failure copy). The full apiproxy, runtime, and ui-conversation suites stay green and `src/api-proxy.ts` remains at the per-file 100% coverage gate.
