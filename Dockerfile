# DSH — the build on this branch (`dsh-local-full`), packaged to run anywhere.
#
#   docker build -t dsh-local .
#   docker run --rm -it -p 127.0.0.1:3080:3080 \
#     -e DEEPSEEK_API_KEY=sk-your-key \
#     -v dsh-home:/home/dsh/.dsh \
#     -v dsh-workspace:/workspace \
#     dsh-local
#
# Then open http://127.0.0.1:3080/.
#
# Publish the port to 127.0.0.1 unless you have put an authenticated layer in
# front of it: this image serves the Web GUI with no login of its own, and the
# agent it drives runs shell commands. Inside the container that means the
# mounted volumes and the API key you pass, not the host.

# ---- build -------------------------------------------------------------------
FROM node:22-bookworm AS build

# `cc` and Node's bundled headers compile the node-addon-system addon (the build
# invokes `cc` directly against `../include/node`).
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential python3 ca-certificates git \
 && rm -rf /var/lib/apt/lists/*

ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
RUN corepack enable

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile

# The root build embeds the source commit (`git rev-parse HEAD`) into the client
# artifacts. The repository's own history stays out of the build context — it is
# far larger than the sources — so a context that carries no metadata gets one
# commit describing exactly this context. A context with `.git` skips this.
RUN git rev-parse HEAD >/dev/null 2>&1 \
 || { git init -q . \
   && git add -A \
   && git -c user.email=docker@localhost -c user.name=docker commit -qm "docker build context"; }

RUN pnpm build

# ---- runtime -----------------------------------------------------------------
# The built workspace is copied whole, so every workspace symlink inside
# node_modules still resolves; only the toolchain is left behind.
FROM node:22-bookworm-slim AS runtime

# git and ripgrep back the agent's own tools; the rest is the base image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git ripgrep \
 && rm -rf /var/lib/apt/lists/*

COPY --from=build /app /app

# The agent executes shell commands and writes files, so it never runs as root:
# an unprivileged user owns its home and workspace, and only those are writable.
RUN useradd --create-home --uid 10001 --shell /bin/bash dsh \
 && mkdir -p /workspace \
 && chown -R dsh:dsh /workspace
USER dsh
ENV HOME=/home/dsh
WORKDIR /workspace

EXPOSE 3080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3080/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# `--host 0.0.0.0` is accepted by THIS branch only: upstream refuses it, because
# binding every interface exposes the agent's remote control to the network. It is
# safe here only alongside a loopback port mapping, as in the header above.
ENTRYPOINT ["node", "/app/apps/cli/lib/bin.js"]
CMD ["web", "--host", "0.0.0.0", "--port", "3080", "--no-open"]
