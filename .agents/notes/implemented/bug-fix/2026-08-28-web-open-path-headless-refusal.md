# Agent Note: The web file-open gesture refuses cleanly on a headless host

Status: implemented

English | [中文](2026-08-28-web-open-path-headless-refusal.zh.md)

## Problem

Clicking a file chip, tool-row file link, or produced-file chip in the web GUI on a headless Linux host (no display server, `xdg-open` not installed) failed with `path open failed: path open failed: spawn xdg-open ENOENT` — a raw Node `execFile` spawn error wrapped twice (once by the gateway's `openTarget`, once by the client `workspaces.openPath`), surfacing process internals to the user. The settings and agent-preset document flows already preflight their native handoff behind `canOpenPaths()` and refuse with a headless-environment message, but the direct `host.openPath` wire method attempted the native spawn unconditionally, and a command missing despite an otherwise-reachable platform check leaked the same raw error. The client dialog handles a clean refusal (reason shown, retry reuses the same path), so the failure was purely a missing capability refusal on the gateway, not a missing dialog.

## Decision

`host.openPath` refuses with an `internal` error naming the target path — `Headless environment: no desktop opener is available on this server; the file remains at: <path>` — before spawning when the default native opener cannot reach a user-visible desktop (`defaults.canOpenPath` pin, else `canOpenNativePath()`); an injected opener is by definition usable and is not gated. Independently, `openTarget` maps an `ENOENT`-coded runner failure (a platform command missing despite detection, e.g. `xdg-open` absent on a display-bearing host) onto the same capability refusal instead of leaking `spawn <cmd> ENOENT`. `openTextFile` is left ungated: its only callers (`settings.openDocument`, `agentPresets.openDocument`) already preflight `canOpenPaths()`, and the `ENOENT` mapping covers the residual case.

## Alternatives considered

- **Gate the chip/tool-row surfaces on `canOpenPath` client-side** — rejected as a design flip: the workspace-file-links note deliberately keeps chips for remote clients even on headless hosts, and a dialog refusal that names the file is the designed fallback for every file affordance.
- **Install `xdg-open` on the host** — rejected: the host has no desktop or display session to receive the handoff; the command would only change the failure shape.
- **Check binary presence inside the native opener** — less precise: an availability probe (PATH lookup or `--version`) adds a spawn per open and still needs the `ENOENT` mapping for the race where the command disappears between check and spawn; the preflight plus `ENOENT` mapping covers both without extra probes.

## Consequences

- A headless deployment now answers the click with a clean, actionable refusal naming the host path instead of a raw spawn error; `describe.canOpenPath` remains the capability advertisement the surfaces gate greedy actions on, and was already `false` on this host.
- A display-bearing host with a missing opener command gets the same clean refusal rather than an internal-looking spawn error.
- The wire contract, schemas, and client flow are unchanged; only the host default path and the failure mapping changed.

## Testing

`packages/host/apiproxy/tests/api-proxy-workspace.spec.ts` gains two cases: a pinned `canOpenPath: false` refusal (no spawn attempt, message names the path), and an injected opener rejecting with an `ENOENT`-coded error mapping to the clean capability message (asserts the raw `spawn xdg-open ENOENT` never reaches the surface). Full apiproxy suite is green and `src/api-proxy.ts` stays at the per-file 100% coverage gate.
