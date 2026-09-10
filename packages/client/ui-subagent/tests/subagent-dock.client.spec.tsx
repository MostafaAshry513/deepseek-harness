// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type {
  SessionId, SessionListState, SessionSummary, SubagentCatalogSnapshot,
} from '@deepseek-ai/dsh-client-runtime/client'
import { SubagentDock, type SubagentDockProps } from '../src/client/SubagentDock.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const PARENT = 'parent' as SessionId
const CHILD = 'child' as SessionId
const t: SubagentDockProps['t'] = makeTranslate(zh)

function catalog(over: Partial<SubagentCatalogSnapshot> = {}): SubagentCatalogSnapshot {
  return {
    entries: [
      {
        kind: 'child', id: CHILD, mode: 'continuable', label: 'worker',
        activity: 'running', hasChildren: false,
      },
      {
        kind: 'child', id: 'child-2' as SessionId, mode: 'one-shot',
        label: 'reviewer', activity: 'inactive', hasChildren: false,
      },
    ],
    parentAvailable: true,
    state: 'ready',
    error: null,
    ...over,
  }
}

function dock(value: SubagentCatalogSnapshot | undefined, summaries?: Readonly<Record<SessionId, SessionSummary>>) {
  const state = {
    ids: [CHILD],
    byId: summaries ?? {
      [CHILD]: {
        id: CHILD,
        title: '正在扫描项目文件',
        displayTitle: 'worker',
        running: true,
        blank: false,
        updatedAt: Date.now(),
      },
    },
    current: PARENT,
    phase: 'ready',
    subagentsByParent: value === undefined ? {} : { [PARENT]: value },
    jobsBySession: {},
    currentAddress: undefined,
  } satisfies SessionListState
  function useSessions<T>(select: (snapshot: SessionListState) => T): T {
    return select(state)
  }
  const openChild = vi.fn()
  const refresh = vi.fn()
  const unusedHook = (() => { throw new Error('unused by SubagentDock') }) as never
  render(<SubagentDock sessionId={PARENT} useSessions={useSessions} openChild={openChild} refresh={refresh} t={t}
    session={{ sessionId: PARENT } as never} input={{ draft: '' } as never}
    useSession={unusedHook} useProjection={unusedHook} useInput={unusedHook} inputActions={unusedHook}
    useWorkspaces={unusedHook}
  />)
  return { openChild, refresh }
}

describe('SubagentDock', () => {
  it('stays absent without a catalog and without descendant evidence', () => {
    dock(undefined)
    expect(document.querySelector('[data-subagent-dock]')).toBeNull()
  })

  it('shows the title header and switches the view on row click', () => {
    const { openChild } = dock(catalog())
    const header = screen.getByRole('button', { name: /子代理/ })
    fireEvent.click(header)
    fireEvent.click(screen.getByRole('button', { name: /切换到 worker/ }))
    expect(openChild).toHaveBeenCalledWith({
      parentSessionId: PARENT,
      childSessionId: CHILD,
      mode: 'continuable',
    })
  })

  it('retries a failed catalog load from the notice row', () => {
    const { refresh } = dock(catalog({
      state: 'error',
      entries: [],
      error: { code: 'internal' as const, message: 'load exploded', details: {} },
    }))
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(refresh).toHaveBeenCalledWith(PARENT)
  })

  it('treats a bare loading catalog as no evidence and hides the strip', () => {
    dock(catalog({ state: 'loading', entries: [] }))
    expect(document.querySelector('[data-subagent-dock]')).toBeNull()
  })

  it('keeps finished sub-agents for a grace window, then clears the strip', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-07T00:00:00Z'))
    const { refresh } = dock(catalog({
      state: 'ready',
      entries: [
        {
          kind: 'child', id: CHILD, mode: 'continuable', label: 'worker',
          activity: 'inactive', hasChildren: false,
        },
      ],
    }))
    expect(document.querySelector('[data-subagent-dock]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /子代理/ }))
    // Well inside the grace window: the row is still listed.
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(document.querySelector('[data-subagent-dock]')).not.toBeNull()
    expect(screen.getByRole('button', { name: /切换到 worker/ })).toBeTruthy()
    // Past the grace window: the strip clears the finished entry entirely.
    act(() => { vi.advanceTimersByTime(2 * 60 * 1000) })
    expect(document.querySelector('[data-subagent-dock]')).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
  })
})
