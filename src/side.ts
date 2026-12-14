import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {
  SubagentActivation,
  SubagentActivationSpec,
  SubagentCatalogEntry,
  SubagentProvider,
} from '@deepseek-ai/dsh-subagent'
import { SIDE_BOUNDARY_PROMPT, SIDE_MODE_LINE, type SideMode } from './prompts.ts'
import type { SidechainModes } from './sidechain-projection.ts'

export type SideActivation = Pick<SubagentActivation, 'childId' | 'result' | 'dispose'>

export type SubagentsLike = {
  getProvider(name: string): Pick<SubagentProvider, 'name' | 'inheritsParentContext' | 'continuable'> | undefined
} & ({
  startActivation(spec: SubagentActivationSpec): Promise<SideActivation>
} | {
  startActivation(spec: Omit<SubagentActivationSpec, 'parent' | 'prompt'> & {
    request: Pick<SubagentActivationSpec, 'parent' | 'prompt'>
  }): Promise<SideActivation>
  listChildren(parentSessionId: SessionId, signal?: AbortSignal): Promise<SubagentCatalogEntry[]>
})

export function startActivation(subagents: SubagentsLike, spec: SubagentActivationSpec): Promise<SideActivation> {
  if ('listChildren' in subagents) {
    const { parent, prompt, ...options } = spec
    return subagents.startActivation({ ...options, request: { parent, prompt } })
  }
  return subagents.startActivation(spec)
}

const LABEL_MAX_CHARS = 48

export function sidePrompt(
  question: string,
  mode: SideMode,
  attachments: readonly ContentBlock[] = [],
  persona?: string,
): ContentBlock[] {
  const text = [SIDE_BOUNDARY_PROMPT, persona, SIDE_MODE_LINE[mode], question.trim()].filter(Boolean).join('\n\n')
  return [{ type: 'text', text }, ...attachments]
}

export function truncateLabel(text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ')
  const chars = [...normalized]
  return chars.length <= LABEL_MAX_CHARS ? normalized : chars.slice(0, LABEL_MAX_CHARS).join('') + '…'
}

/** Render the direct-child catalog as readable lines for `/side list`. */
export function formatSideList(entries: readonly SubagentCatalogEntry[], modes: SidechainModes = {}): string {
  if (entries.length === 0) {
    return 'No side conversations yet. Start one with /side <question>.'
  }
  const lines = entries.map((entry) => {
    const mode = modes[entry.id] ?? (entry.mode === 'one-shot' ? 'btw' : entry.mode === 'continuable' ? 'side' : entry.mode)
    return `- [${mode}] ${entry.label ?? '(one-shot)'} — ${entry.id}`
  })
  return lines.join('\n')
}
