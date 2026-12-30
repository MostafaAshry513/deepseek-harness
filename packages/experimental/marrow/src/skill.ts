/** The packaged Marrow skill, listed independently of whether the CLI is installed. */

import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { BUNDLED_SKILL_RANK, type SkillCandidate, SkillDefinition, SkillProvider } from '@deepseek-ai/dsh-skill'

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u

/** Serves the connector's one skill from its package directory. */
export class MarrowSkillProvider implements SkillProvider {
  readonly name = 'marrow'
  private readonly candidate: SkillCandidate

  constructor(private readonly entry: string) {
    this.candidate = {
      name: 'marrow',
      description: 'Search earlier DSH sessions with the local Marrow CLI.',
      invocation: { modelInvocable: true, userInvocable: true },
      provider: this.name,
      source: 'bundled',
      rank: BUNDLED_SKILL_RANK,
      locator: entry,
      resourceBase: { kind: 'directory', path: dirname(entry) },
    }
  }

  list(): Promise<SkillCandidate[]> {
    return Promise.resolve([this.candidate])
  }

  async get(): Promise<SkillDefinition> {
    const raw = await readFile(this.entry, 'utf8')
    const { rank: _rank, locator: _locator, ...summary } = this.candidate
    return { ...summary, content: raw.replace(FRONTMATTER, '').trim() }
  }
}
