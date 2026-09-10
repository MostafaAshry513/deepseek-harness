/**
 * Subagent dock: the sub-agent counterpart of the todo/queue dock strips.
 * A title header (lead icon, status-progress summary, chevron) over one row
 * per sub-agent; clicking a row switches the main view to that sub-agent.
 */

import { useEffect, useMemo, useState } from 'react'
import {
  type SessionId, type SubagentAddress,
  type SubagentCatalogSnapshot,
} from '@deepseek-ai/dsh-client-runtime/client'
import {
  IconBranchOutline16, IconChevronDownOutline14, IconChevronRightOutline14, IconChevronUpOutline14, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from './locales.ts'
import css from './SubagentDock.module.css'

/** Business actions supplied by the dock registration (same verbs as the header catalog). */
export interface SubagentDockInjected {
  openChild: (address: SubagentAddress) => void
  refresh: (parentSessionId: SessionId) => void
}

/** Full props for the sub-agent dock strip. */
export type SubagentDockProps =
  PropsRuntime<'conversation.input.dock'> & SubagentDockInjected & PropsLocale<typeof NS>

/** Finished sub-agents remain listed this long before the dock cleans them up. */
const FINISHED_KEEP_MS = 2 * 60 * 1000

/** Dock visibility refresh cadence while finished entries await cleanup. */
const FINISHED_TICK_MS = 10 * 1000

/** A dock row: catalog entry, or a summary-backed fallback before the catalog lands. */
interface DockRow {
  readonly id: SessionId
  readonly mode: 'one-shot' | 'continuable'
  readonly label: string
  readonly activity: 'running' | 'inactive'
}

/** Direct children of one parent, in host catalog order. */
function catalogRows(entries: readonly SubagentCatalogSnapshot['entries'][number][]): readonly DockRow[] {
  return entries.flatMap((entry) => (
    entry.kind === 'child'
      ? [{ id: entry.id, mode: entry.mode, label: entry.label ?? entry.id, activity: entry.activity }]
      : []
  ))
}

/**
 * Sub-agent dock in the todo/queue posture: a collapse header ("子代理" with a
 * running/done progress summary) over one row per sub-agent. Clicking a row
 * switches the main conversation view to that sub-agent; finished sub-agents
 * clear after a grace window so the strip never accumulates old work.
 * @param props - session scope, the open/refresh verbs, and the locale seat.
 * @returns the strip, or null while this session has no sub-agents.
 */
export function SubagentDock({ sessionId, useSessions, openChild, refresh, t }: SubagentDockProps) {
  const [collapsed, setCollapsed] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const catalogs = useSessions(state => state.subagentsByParent)
  const summaries = useSessions(state => state.byId)
  const catalog = catalogs[sessionId]
  const catalogChildren = useMemo(() => catalogRows(catalog?.entries ?? []), [catalog])
  // Finished sub-agents stay listed for one grace window, then the strip
  // clears them so finished work does not accumulate in the dock.
  const finishedAt = useMemo(() => new Map<SessionId, number>(), [])
  for (const entry of catalogChildren) {
    if (entry.activity !== 'running' && !finishedAt.has(entry.id)) {
      finishedAt.set(entry.id, Date.now())
    }
  }
  const freshChildren = catalogChildren.filter(entry => (
    entry.activity === 'running' || (finishedAt.get(entry.id) ?? 0) + FINISHED_KEEP_MS > now
  ))
  // Summary-backed fallback rows: the session list announces sub-agent
  // children before (or without) the descriptor catalog, so the strip and
  // its switches work immediately after a delegation spawns.
  const summaryChildren = Object.values(summaries).filter(summary => (
    summary.origin === 'subagent' && summary.parentId === sessionId
  ))
  const fallbackRows = summaryChildren.map(summary => ({
    id: summary.id,
    mode: 'continuable' as const,
    label: summary.displayTitle ?? summary.id,
    activity: (summary.running ? 'running' : 'inactive') as 'running' | 'inactive',
  }))
  const rows = freshChildren.length > 0 ? freshChildren : fallbackRows
  const runningRows = rows.filter(entry => entry.activity === 'running').length
  const idleRows = rows.length - runningRows
  // Visibility is display-driven with a grace window for finished work: a
  // failed load stays visible with its retry.
  const visible = catalog === undefined
    ? rows.length > 0
    : catalog.state === 'error' || rows.length > 0
  useEffect(() => {
    if (!visible) return
    // Ask for the descriptor catalog once rendered, and keep the grace window
    // ticking while finished entries await cleanup.
    if (catalog === undefined || catalog.state === 'loading') refresh(sessionId)
    const timer = setInterval(() => { setNow(Date.now()) }, FINISHED_TICK_MS)
    return () => { clearInterval(timer) }
  }, [visible, catalog, refresh, sessionId, rows.length, runningRows])
  if (!visible) return null

  const progress = [
    ...runningRows > 0 ? [t('dock.progress.running', { n: runningRows })] : [],
    ...idleRows > 0 ? [t('dock.progress.done', { n: idleRows })] : [],
  ].join('\u2002·\u2002')

  return (
    <section className={css.root} data-subagent-dock="" aria-label={t('dock.title')}>
      <div className={css.body}>
        {rows.length > 0 && (
          <button
            type="button"
            className={css.header}
            aria-expanded={!collapsed}
            onClick={() => { setCollapsed(v => !v) }}
          >
            <span className={css.lead} aria-hidden><IconBranchOutline16 /></span>
            <span className={css.title}>{t('dock.title')}</span>
            <span className={css.progress}>{progress}</span>
            <span className={css.chevron} aria-hidden>
              {collapsed ? <IconChevronUpOutline14 /> : <IconChevronDownOutline14 />}
            </span>
          </button>
        )}
        {catalog?.state === 'error' && (
          <ul className={css.list}>
            <li className={css.noticeRow}>
              <span>{catalog.error?.message ?? t('load.error')}</span>
              <button type="button" className={css.retry} onClick={() => { refresh(sessionId) }}>
                {t('retry')}
              </button>
            </li>
          </ul>
        )}
        {!collapsed && (
          <ul className={css.list}>
            {rows.map(entry => {
              const summary = summaries[entry.id]
              const label = entry.label
              return (
                <li key={entry.id} className={css.item} data-status={entry.activity}>
                  <button
                    type="button"
                    className={css.itemButton}
                    aria-label={t('dock.open', { name: label })}
                    title={[summary?.title, entry.mode === 'one-shot' ? t('mode.oneShot') : t('mode.continuable')].filter(Boolean).join(' · ')}
                    onClick={() => {
                      setCollapsed(true)
                      openChild({ parentSessionId: sessionId, childSessionId: entry.id, mode: entry.mode })
                    }}
                  >
                    <span className={css.glyph} aria-hidden>
                      <StateDot state={entry.activity === 'running' ? 'ongoing' : 'done'} />
                    </span>
                    <span className={css.content}>{label}</span>
                    <span className={css.open} aria-hidden><IconChevronRightOutline14 /></span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
