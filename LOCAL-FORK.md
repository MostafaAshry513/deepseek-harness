# Local fork: DSH 0.1.1-rc.2 with local work

This branch (`dsh-local-full`) is a fork of [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
carrying a local working tree on top of the `0.1.1-rc.2` release (`b150a551b8`).
It exists so this build can be reproduced and used by anyone, not just the machine
it was written on. MIT licensed, like its parent.

Upstream `master` has since moved on to the `0.1.5` line. Nothing here has been
rebased onto it, and several files below have no counterpart at those paths
any more. Treat this as a parallel 0.1.1-line build, not as an upstream branch.

## Build and run

```sh
git clone -b dsh-local-full https://github.com/MostafaAshry513/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm build
node apps/cli/lib/bin.js web --host 127.0.0.1 --no-open
```

Node `^22.19 || >=24`. The server prints the URL it serves; the Web GUI is the
entry point.

### Docker

No Node install needed on the host:

```sh
docker build -t dsh-local .
docker run --rm -it -p 127.0.0.1:3080:3080 \
  -e DEEPSEEK_API_KEY=sk-your-key \
  -v dsh-home:/home/dsh/.dsh \
  -v dsh-workspace:/workspace \
  dsh-local
```

Then open `http://127.0.0.1:3080/`. The image compiles this branch inside the
build, runs as an unprivileged user (`dsh`, uid 10001), and keeps its settings and
workspace in the two named volumes.

Keep the port published to `127.0.0.1`, as above. The GUI has no login of its
own — that is upstream's design, not something this branch changed — and the agent
it drives executes shell commands. Publishing the port to your network hands that
control to anyone who can reach it, limited to the container's volumes and the API
key you passed rather than your host, which is the reason to run it in a container
in the first place.

The `Dockerfile` also passes `--host 0.0.0.0` inside the container, which **only
this branch accepts**: upstream refuses that flag outright because binding every
interface exposes the agent to the network.

## What is different from 0.1.1-rc.2

### New features

- **Composer file upload to the host working directory.** A new gateway RPC
  `host.uploadFile({ name, data })` lets the browser pick one file, base64 it,
  and have the host write the decoded bytes into its working directory. The name
  is restricted to a single non-blank path segment (no separators, no `.`/`..`)
  so no browser payload can address an arbitrary target, and the decoded payload
  is capped at 32 MiB. A new composer action `conversation.input.upload` shows
  name-and-size chips; on send, the client queues one user message naming the
  written absolute path.
- **Remote file read plus an in-app viewer.** `host.readFile({ path })` returns
  `{ name, dataBase64, mediaType? }` capped at 8 MiB, and a `FileViewer` modal
  renders text with line numbers and syntax highlighting, falls back to a
  binary-and-size notice, and offers Download and Open-externally. Tool-row file
  links open this viewer instead of only the host open flow.
- **Open-in-browser fallback.** When the host cannot open a path natively, the
  client opens the fetched bytes through a blob tab, falling back to a download
  when the tab is blocked.
- **Conversation editing.** Rewrite a past user message (forks the session at the
  computed cut turn and re-prompts), rewind a queue row and everything after it,
  a `SubagentDock` strip listing child sessions with switch-and-retry, and a
  "back to main" pill in a subagent header.

### Bug fixes

- **A settings write no longer deletes unobserved external edits.** The write
  path rendered a caller-derived section against a fresher on-disk document, so
  an external edit that added a key inside the namespace being written was
  deleted by the write. `persist(ns, section, derive)` now re-derives the stored
  section from the reconciled base and returns it. *(This one is still a live bug
  in upstream 0.1.5; see the branch `fix/settings-write-reconciles-base` on this
  fork for a version of the fix built on current master.)*
- **The raw session-log read runs on the per-id operation chain**, so exporting a
  live, actively appending session converges instead of re-reading the whole log
  forever.
- **The host open-path gesture refuses cleanly on a headless host**, answering
  with a dedicated error that names the target path instead of a twice-wrapped
  `spawn xdg-open ENOENT`.

### Trust and deployment changes — read this before exposing a port

These weaken the loopback and DNS-rebinding fence that guards the whole `/api`
surface. They are deliberate, they exist to make a remote or LAN deployment
reachable, and they are **not** proposed upstream:

- `DSH_DISABLE_SECURITY=1` (or `true`) makes `isTrustedApiRequest` return `true`
  before any authority check.
- `ConnectionHandle.isLoopback` is reported `true` unconditionally; the
  `isLoopbackHostname` test is dropped, so consumers always take the
  host-persisted settings source.
- The `--host 0.0.0.0` refusal is removed, and `resolveLanTrust` additionally
  trusts `<a-b-c-d>.sslip.io` for every non-internal LAN IPv4.
- `host.readFile` accepts a client-supplied path with no cwd confinement.

Upstream still refuses `--host 0.0.0.0`; that guard's message reads "it would
expose remote code execution to the network". Do not run this build on an
untrusted network, and prefer `--host` with explicitly declared trusted host
names if you only need one machine to reach it.

## Before you build this instead of upstream

Upstream `0.1.5` ships a **better** file-upload implementation than the one here:
session-addressed, streaming, with byte progress, cancellation and staged
receipts, over a binary route. If file upload is all you want, use upstream. The
parts of this branch that upstream has no equivalent for are the in-app file
viewer, past-message rewriting, queue rewind, the subagent dock, and the three
bug fixes above.
