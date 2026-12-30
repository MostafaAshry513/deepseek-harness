---
description: "Project DSH sessions into a local Marrow home and provide the Marrow search skill."
kind: "package-bundle"
---

# @deepseek-ai/dsh-marrow

English | [中文](README.zh.md)

## Summary

This experimental connector makes DSH sessions searchable with the unmodified [Marrow](https://github.com/austeane/blood-marrow) CLI. It projects logical Session events into Claude Code-compatible JSONL transcripts and registers a `marrow` skill that tells agents how to search them. Marrow is installed separately.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Enable `@deepseek-ai/dsh-marrow` in a profile. The connector creates `$DSH_HOME/marrow/roots` and writes projected transcripts under `$DSH_HOME/marrow/projects`. It does not read or replace the separate `~/.marrow` configuration.

Install Marrow from its [release instructions](https://github.com/austeane/blood-marrow#install), then search through a shell:

```bash
export MARROW_HOME="${DSH_HOME:-$HOME/.dsh}/marrow"
marrow webhook retry policy payment failed backoff
marrow show SESSION_ID LINE
```

### Configure

| Field | Default | Meaning |
|---|---|---|
| `home` | `$DSH_HOME/marrow` | Directory receiving `roots` and the projected `projects` tree |

The generated [config catalog](../../../docs/config-catalog.md#deepseek-aidsh-marrow) is the exhaustive source for accepted fields.

<a id="understand-the-implementation"></a>
## Understand the implementation

The connector opens stored sessions through `ctx.sessionPersistence` and reads from each handle's `inheritedEventCount`, so inherited parent history is not projected again. It converts titles, human and delegated prompts, visible assistant text, tool calls, and tool results into Marrow's existing Claude Code JSONL format. DSH's optional `session-` prefix is removed from projected session and worker ids so the stock Marrow release can address them. Runtime context, reasoning, request headers, and other internal events are omitted. Live `session/event` records append after the initial projection, with per-session queues and sequence checks preventing duplicates. Existing files are replaced during startup backfill; later events append. Disposal waits for queued writes.

The `roots` file selects the projected directory with account `dsh`. Files are created with owner-only permissions where the platform supports them. The connector does not invoke Marrow, alter its index, install it, or change DSH's session-query provider.

<a id="model-experience"></a>
## Model Experience

### Skill catalog entry

#### What the model sees

The skill catalog includes `marrow`, which explains how to set `MARROW_HOME`, search with keywords, narrow by role/project/date, and open a result. The model loads it on demand and runs Marrow through existing shell tools under the current sandbox and approval policy. The connector adds no tool schemas and no system prompt text.

##### Catalog description

```markdown
Search earlier DSH sessions with the local Marrow CLI. Use for prior decisions, commands, files, errors, and work that may already be complete.
```

#### Token effect

Zero additional request tokens until the model loads the skill; search results consume the tokens printed by Marrow.

#### KV Cache effect

The connector itself does not change the request prefix. Loading the skill appends content in the ordinary skill message flow.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Marrow is an external CLI dependency and is not bundled.
- The connector currently targets Marrow's Claude Code transcript reader, not DSH's physical JSONL or zstd format.
- Projected transcripts contain sensitive local history. Marrow masks likely credentials when indexing, but the projected files themselves are not redacted.
- Disabling the connector stops future projection; it does not delete the Marrow home or previously projected sessions.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
