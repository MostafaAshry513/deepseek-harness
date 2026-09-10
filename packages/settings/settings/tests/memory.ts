/**
 * In-memory settings provider fixture: the smallest real subclass of the Service Definition,
 * used by the base-class behavior suite in place of a file- or network-backed
 * provider. Kept in `tests/` because production providers live in their own
 * packages.
 */

import { SettingsProvider, type SettingsNamespace } from '../src/index.ts'

/** Whether a stored value is a plain object for derivation purposes. */
function isMapLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** In-memory provider exposing the protected provider hooks to tests. */
export class MemorySettings extends SettingsProvider {
  /** Raw document the provider "storage" currently holds. */
  doc: Record<string, unknown>
  /** Every persist() call observed, in order. */
  persisted: Array<{ ns: SettingsNamespace; section: Record<string, unknown> }> = []
  /** When false, update() must reject before reaching persist(). */
  writableFlag: boolean

  /** Artificial persist latency so tests can interleave concurrent updates. */
  persistDelayMs: number

  constructor(ctx: ConstructorParameters<typeof SettingsProvider>[0], options?: {
    doc?: Record<string, unknown>
    writable?: boolean
    persistDelayMs?: number
  }) {
    super(ctx)
    this.doc = structuredClone(options?.doc ?? {})
    this.writableFlag = options?.writable ?? true
    this.persistDelayMs = options?.persistDelayMs ?? 0
  }

  get writable(): boolean {
    return this.writableFlag
  }

  protected load(): Promise<Record<string, unknown>> {
    return Promise.resolve(structuredClone(this.doc))
  }

  protected async persist(
    ns: SettingsNamespace,
    _section: Record<string, unknown>,
    derive: (base: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (this.persistDelayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, this.persistDelayMs))
    }
    // Storage is this same in-memory document, so deriving from it cannot
    // differ from the caller's section; do it anyway to exercise the same
    // contract a reconciling provider follows.
    const base = isMapLike(this.doc[ns]) ? this.doc[ns] : {}
    const stored = derive(base)
    this.persisted.push({ ns, section: structuredClone(stored) })
    this.doc[ns] = structuredClone(stored)
    return stored
  }

  /** Simulate an external storage change reaching the provider. */
  pushExternal(doc: Record<string, unknown>): void {
    this.doc = structuredClone(doc)
    this.publish(structuredClone(doc))
  }
}
