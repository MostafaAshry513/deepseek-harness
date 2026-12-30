import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { SessionId, SessionSeq, type Session, type SessionEvent, type SessionHeader } from '@deepseek-ai/dsh-session'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Marrow from '../src/index.ts'
import { marrowRecords } from '../src/projector.ts'

const MAIN = SessionId('session-01234567-89ab-4cde-8f01-23456789abcd')
const CHILD = SessionId('session-76543210-89ab-4cde-8f01-23456789abcd')

function header(id: SessionId = MAIN, parent?: SessionId): SessionHeader {
  return {
    version: 4,
    id,
    createdAt: 1796119200000,
    cwd: '/tmp/demo',
    isSeeded: false,
    delegationDepth: 0,
    ...(parent === undefined ? {} : { parentSession: parent, origin: 'subagent' as const }),
  }
}

function event(type: string, data: unknown, seq = 0): SessionEvent {
  const base = { type, seq: SessionSeq(seq), time: 1796119200000 + seq * 1000, data }
  if (['user/message', 'assistant/message', 'tool/call', 'tool/result'].includes(type)) return { ...base, surfaceOp: 'append' } as SessionEvent
  return base as SessionEvent
}

function records(headerValue: SessionHeader, events: SessionEvent[]): Record<string, unknown>[] {
  return events.flatMap(item => marrowRecords(headerValue, item)).map(line => JSON.parse(line) as Record<string, unknown>)
}

describe('Marrow record projection', () => {
  it('keeps titles, visible text and tool activity while dropping internal context and reasoning', () => {
    const output = records(header(), [
      event('session/title', { title: 'Bird count', messageSeqs: [SessionSeq(1)], source: { kind: 'fallback' } }),
      event('user/message', { content: [{ type: 'text', text: 'count the walrus' }], source: { kind: 'user' } }, 2),
      event('user/message', { content: [{ type: 'text', text: 'hidden' }], source: { kind: 'runtime-context' } }, 3),
      event('assistant/message', { message: { role: 'assistant', content: [
        { type: 'reasoning', text: 'hidden' }, { type: 'text', text: 'I see a heron' },
      ] } }, 4),
      event('tool/call', { callId: 'call-1', name: 'bash', arguments: '{"command":"ls nest"}' }, 5),
      event('tool/result', { message: { role: 'tool', toolCallId: 'call-1', content: [{ type: 'text', text: 'one nest' }], isError: true } }, 6),
    ])

    expect(output.map(row => row.type)).toEqual(['custom-title', 'user', 'assistant', 'assistant', 'user'])
    expect(output[1]?.message).toMatchObject({ content: 'count the walrus' })
    expect(output[2]?.message).toMatchObject({ content: [{ type: 'text', text: 'I see a heron' }] })
    expect(output[3]?.message).toMatchObject({ content: [{ type: 'tool_use', id: 'call-1', input: '{"command":"ls nest"}' }] })
    expect(output[4]?.message).toMatchObject({ content: [{ type: 'tool_result', tool_use_id: 'call-1', is_error: true }] })
    expect(JSON.stringify(output)).not.toContain('hidden')
  })

  it('groups only origin-classified workers and leaves ordinary forks independent', () => {
    const worker = records(header(CHILD, MAIN), [event('user/message', { content: 'task', source: { kind: 'user' } })])[0]!
    expect(worker).toMatchObject({ sessionId: MAIN.slice(8), agentId: CHILD.slice(8) })

    const forkHeader = { ...header(CHILD), parentSession: MAIN }
    const fork = records(forkHeader, [event('user/message', { content: 'task', source: { kind: 'user' } })])[0]!
    expect(fork).toMatchObject({ sessionId: CHILD.slice(8) })
    expect(fork).not.toHaveProperty('agentId')
  })
})

describe('Marrow connector', () => {
  let ctx: Context
  let root: string

  afterEach(async () => {
    await ctx?.fiber.dispose()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  })

  it('backfills real JSONL persistence, appends live events, and publishes the skill', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-marrow-'))
    ctx = new Context()
    await ctx.use(SkillRegistry)
    await ctx.use(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })

    const writer = await ctx.sessionPersistence.create(header())
    await writer.append([
      event('user/message', { id: 'user-0', role: 'user', content: [{ type: 'text', text: 'count the walrus' }], source: { kind: 'user' } }),
      event('session/title', { title: 'Bird count', messageSeqs: [SessionSeq(0)], source: { kind: 'fallback' } }, 1),
    ])
    await writer.close()

    const home = join(root, 'marrow')
    await ctx.use(Marrow, { home })

    const transcript = join(home, 'projects', encodeURIComponent('/tmp/demo'), `${MAIN}.jsonl`)
    await vi.waitFor(async () => {
      const content = await readFile(transcript, 'utf8')
      expect(content).toContain('Bird count')
      expect(content).toContain('count the walrus')
    })
    expect(await readFile(join(home, 'roots'), 'utf8')).toBe(`dsh\tclaude\t${join(home, 'projects')}\n`)

    ctx.emit('session/event', { id: MAIN, header: header() } as Session,
      event('assistant/message', { message: { id: 'assistant-2', role: 'assistant', content: [{ type: 'text', text: 'I see a heron' }] } }, 2))
    await vi.waitFor(async () => { expect(await readFile(transcript, 'utf8')).toContain('I see a heron') })

    expect((await ctx.skills.list()).map(skill => skill.name)).toContain('marrow')
    const skill = await ctx.skills.get('marrow')
    expect(skill?.content).toContain('export MARROW_HOME')
    expect(skill?.content).toContain('marrow show SESSION_ID LINE')
  })
})
