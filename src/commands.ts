import { CommandDefinitionId, type CommandDefinition, type CommandInvocation, type CommandResult } from '@deepseek-ai/dsh-commands'
import type { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
import type { SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import type { Config } from './index.ts'
import { SIDE_DEFINITION_ID } from './command-result.ts'
import type { SideMode } from './prompts.ts'
import type { SettlementSilence } from './settle-silence.ts'
import { formatSideList, sidePrompt, truncateLabel } from './side.ts'

export function createSidechainCommands(
  subagents: Pick<SubagentRuntime, 'getProvider' | 'startActivation'>,
  config: Config,
  settlementSilence: Pick<SettlementSilence, 'reserveChild'>,
  projections: Pick<SessionProjectionRegistry, 'snapshot'>,
  sideName = 'side',
): [CommandDefinition, CommandDefinition] {
  function providerError(): string | undefined {
    const provider = subagents.getProvider(config.providerName)
    if (provider === undefined) {
      return `sidechain: provider "${config.providerName}" is not registered — mount @deepseek-ai/dsh-subagent-fork-in-process (or set providerName in the plugin config).`
    }
    if (!provider.continuable || !provider.inheritsParentContext) {
      return `sidechain: provider "${config.providerName}" must be a local fork provider so side conversations inherit history and enforce tool restrictions.`
    }
    return undefined
  }

  async function start(mode: SideMode, question: string, invocation: CommandInvocation): Promise<CommandResult> {
    const { agent, attachments, signal } = invocation
    try {
      const label = truncateLabel(question)
      const run = await subagents.startActivation({
        provider: config.providerName,
        parent: agent,
        childId: settlementSilence.reserveChild(agent),
        label: mode === 'btw' ? `BTW: ${label}` : label,
        prompt: sidePrompt(question, mode, attachments, config.persona),
        delivery: 'caller',
        signal,
      })
      if (mode === 'btw') {
        void run.result.finally(() => run.dispose()).catch(() => {})
      }
      const title = mode === 'btw' ? 'BTW question' : 'Side conversation'
      return { kind: 'success', text: `${title} started: ${run.childId}.` }
    } catch (error) {
      const failure = mode === 'btw' ? '/btw failed' : 'failed to start side conversation'
      return { kind: 'error', text: `sidechain: ${failure}: ${messageOf(error)}` }
    }
  }

  const options = { recordInput: false, input: { hint: '<question>', attachments: true } }
  return [
    {
      ...options,
      name: sideName,
      definitionId: CommandDefinitionId(SIDE_DEFINITION_ID),
      description: 'Start a side conversation in a fork of the current session',
      async handler(invocation) {
        const error = providerError()
        if (error) return { kind: 'error', text: error }
        const question = invocation.rawInput.trim()
        if (!question) return { kind: 'error', text: `/${sideName} requires a question: /${sideName} <question>` }
        if (question !== 'list' && question !== 'ls') return start('side', question.replace(/^--\s+/, ''), invocation)
        try {
          invocation.signal.throwIfAborted()
          const { subagentCatalog, sidechainModes } = projections.snapshot(
            invocation.agent.session, ['subagentCatalog', 'sidechainModes'],
          ).values
          if (subagentCatalog === undefined) throw new Error('subagent catalog projection is not available')
          return { kind: 'success', text: formatSideList(subagentCatalog, sidechainModes, sideName) }
        } catch (error) {
          return { kind: 'error', text: `sidechain: failed to list side conversations: ${messageOf(error)}` }
        }
      },
    },
    {
      ...options,
      name: 'btw',
      description: 'Ask a quick question in a fork of the current session',
      async handler(invocation) {
        const question = invocation.rawInput.trim()
        if (!question) return { kind: 'error', text: '/btw requires a question: /btw <question>' }
        const error = providerError()
        if (error) return { kind: 'error', text: error }
        return start('btw', question, invocation)
      },
    },
  ]
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
