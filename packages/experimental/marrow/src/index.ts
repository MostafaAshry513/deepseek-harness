/**
 * Marrow connector: projects DSH session events into a private Marrow home and registers the search skill.
 * @module @deepseek-ai/dsh-marrow
 */

import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-session-persistence'
import type {} from '@deepseek-ai/dsh-skill'
import { MarrowProjector } from './projector.ts'
import { MarrowSkillProvider } from './skill.ts'

/** Plugin name. */
export const name = 'marrow'

/** Services required to read sessions and publish the skill. */
export const inject = ['sessionPersistence', 'skills']

/** Connector settings. */
export interface Config {
  /** Marrow home containing `roots` and `projects`; defaults to `$DSH_HOME/marrow`. */
  home?: string
}

/** Validates {@link Config}. */
export const Config: z<Config> = z.object({
  home: z.string().min(1).default(dshHomePath('marrow')),
})

const ENTRY = fileURLToPath(new URL('./SKILL.md', import.meta.url))

/**
 * Start the event projector and register the packaged skill.
 * @param ctx - Context carrying session persistence and the skill registry.
 * @param config - Marrow home override.
 */
export function apply(ctx: Context, config: Config): void {
  const projector = new MarrowProjector(ctx, config.home ?? dshHomePath('marrow'))
  ctx.skills.registerProvider(() => new MarrowSkillProvider(ENTRY))
  ctx.effect(async () => {
    await projector.start()
    return () => projector.close()
  })
}
