/** Project logical Session events into the JSONL records Marrow already reads. */

import { appendFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent, SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-title'

interface TextBlock {
  readonly type: string
  readonly text?: string
}

type MessageContent = string | readonly TextBlock[]

function textOf(content: MessageContent): string {
  if (typeof content === 'string') return content
  return content.filter(block => block.type === 'text' && block.text !== undefined).map(block => block.text).join('\n')
}

function marrowId(id: SessionId): string {
  return id.startsWith('session-') ? id.slice(8) : id
}

function envelope(header: SessionHeader, time: number): Record<string, unknown> {
  const worker = header.origin === 'subagent' && header.parentSession !== undefined
  return {
    sessionId: marrowId(worker ? header.parentSession ?? header.id : header.id),
    ...(worker ? { agentId: marrowId(header.id) } : {}),
    cwd: header.cwd ?? '',
    entrypoint: 'cli',
    timestamp: new Date(time).toISOString(),
  }
}

/** Convert one DSH event into zero or more Claude Code-compatible JSONL records. */
export function marrowRecords(header: SessionHeader, event: SessionEvent): string[] {
  const base = envelope(header, event.time)
  if (event.type === 'session/title') {
    return [JSON.stringify({ type: 'custom-title', ...base, customTitle: event.data.title })]
  }
  if (event.type === 'user/message') {
    const kind = event.data.source.kind
    if (!['user', 'schedule', 'goal', 'tool-goal', 'agent-message'].includes(kind)) return []
    const content = textOf(event.data.content)
    if (content.length === 0) return []
    return [JSON.stringify({ type: 'user', ...base, message: { role: 'user', content } })]
  }
  if (event.type === 'assistant/message') {
    const content = event.data.message.content
    const texts = content.flatMap(block => block.type === 'text' ? [{ type: 'text', text: block.text }] : [])
    if (texts.length === 0) return []
    return [JSON.stringify({ type: 'assistant', ...base, message: { role: 'assistant', content: texts } })]
  }
  if (event.type === 'tool/call') {
    const call = {
      type: 'tool_use',
      id: event.data.callId,
      name: event.data.name,
      input: event.data.arguments,
    }
    return [JSON.stringify({ type: 'assistant', ...base, message: { role: 'assistant', content: [call] } })]
  }
  if (event.type === 'tool/result') {
    const result = {
      type: 'tool_result',
      tool_use_id: event.data.message.toolCallId,
      content: textOf(event.data.message.content),
      is_error: event.data.message.isError === true,
    }
    return [JSON.stringify({ type: 'user', ...base, message: { role: 'user', content: [result] } })]
  }
  return []
}

async function writeAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temporary, content, { mode: 0o600, flag: 'wx' })
  await rename(temporary, path)
}

/** Maintains one append-only Marrow transcript per DSH session. */
export class MarrowProjector {
  private readonly transcripts: string
  private readonly sequences = new Map<SessionId, number>()
  private readonly pending = new Map<SessionId, Promise<void>>()
  private closed = false

  constructor(private readonly ctx: Context, private readonly home: string) {
    this.transcripts = join(home, 'projects')
    ctx.on('session/event', (session, event) => { this.enqueue(session, event) })
  }

  /** Write Marrow's root configuration and project all currently stored sessions. */
  async start(): Promise<void> {
    await writeAtomic(join(this.home, 'roots'), `dsh\tclaude\t${this.transcripts}\n`)
    const snapshots = await this.ctx.sessionPersistence.list()
    await Promise.all(snapshots.map(snapshot => this.track(snapshot.header.id, () => this.rebuild(snapshot.header.id))))
  }

  /** Flush queued writes before the connector unloads. */
  async close(): Promise<void> {
    this.closed = true
    await Promise.allSettled(this.pending.values())
  }

  private enqueue(session: Session, event: SessionEvent): void {
    if (this.closed) return
    void this.track(session.id, () => this.append(session, event)).catch((error: unknown) => {
      this.ctx.logger.warn(`marrow: could not project session ${session.id}: ${error instanceof Error ? error.message : String(error)}`)
    })
  }

  private track(id: SessionId, operation: () => Promise<void>): Promise<void> {
    const previous = this.pending.get(id) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(operation)
    this.pending.set(id, next)
    return next
  }

  private async rebuild(id: SessionId): Promise<void> {
    if (this.closed) return
    const handle = await this.ctx.sessionPersistence.open(id, 'read')
    try {
      const { events } = await handle.read(handle.inheritedEventCount)
      const lines = events.flatMap(event => marrowRecords(handle.header, event))
      await this.write(handle.header, lines)
      this.sequences.set(id, events.at(-1)?.seq ?? handle.inheritedEventCount - 1)
    } finally {
      await handle.close()
    }
  }

  private async append(session: Session, event: SessionEvent): Promise<void> {
    if (this.closed) return
    if (!this.sequences.has(session.id)) await this.rebuild(session.id)
    if (event.seq <= (this.sequences.get(session.id) ?? -1)) return
    const lines = marrowRecords(session.header, event)
    if (lines.length > 0) await this.appendLines(session.header, lines)
    this.sequences.set(session.id, event.seq)
  }

  private path(header: SessionHeader): string {
    return join(this.transcripts, encodeURIComponent(header.cwd ?? ''), `${encodeURIComponent(header.id)}.jsonl`)
  }

  private async write(header: SessionHeader, lines: readonly string[]): Promise<void> {
    const content = lines.length === 0 ? '' : `${lines.join('\n')}\n`
    await writeAtomic(this.path(header), content)
  }

  private async appendLines(header: SessionHeader, lines: readonly string[]): Promise<void> {
    const path = this.path(header)
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await appendFile(path, `${lines.join('\n')}\n`, { mode: 0o600 })
  }
}
