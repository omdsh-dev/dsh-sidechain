import type { CommandNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { Button, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { commandModes, sideCommandResult } from '../command-result.ts'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { NativeChildActions } from './native-sidebar.tsx'
import { NS } from './locales.ts'

/** Props supplied by the keyed command row. */
export interface SideCommandCardProps extends NativeChildActions, PropsLocale<typeof NS> {
  node: CommandNode
}

const MARKDOWN_LABELS = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
} as const

export function resolveChildSessionId(node: CommandNode): SessionId | undefined {
  const created = sideCommandResult(node.outcome)
  if (!created || node.name === null) return undefined
  return created.mode === commandModes.get(node.name) ? created.childId : undefined
}

/** Last resolved child id for each observed sidechain command. */
export type ObservedSideCommands = ReadonlyMap<CommandNode['commandId'], SessionId | undefined>

/**
 * Fold one command-node snapshot into the observer state.
 *
 * The first snapshot is a replay baseline and emits nothing. Later snapshots
 * emit a child when a post-mount command appears already settled or an
 * observed pending command settles. The mount timestamp excludes late
 * history hydration; recording the resolved id makes repeats idempotent.
 */
export function observeCreatedChildren(
  previous: ObservedSideCommands | undefined,
  nodes: readonly CommandNode[],
  startedAt: number,
): { known: ObservedSideCommands; children: readonly SessionId[] } {
  const known = new Map(previous)
  const children: SessionId[] = []
  for (const node of nodes) {
    if (node.name === null || !commandModes.has(node.name)) continue
    const child = resolveChildSessionId(node)
    if (
      previous !== undefined
      && node.time >= startedAt
      && child !== undefined
      && previous.get(node.commandId) !== child
    ) {
      children.push(child)
    }
    known.set(node.commandId, child)
  }
  return { known, children }
}

/** The command card can reopen history; the composer observer owns live discovery. */
export function SideCommandCard({ node, openChild, t }: SideCommandCardProps): React.JSX.Element {
  const childId = resolveChildSessionId(node)
  const outcome = node.outcome
  const label = outcome === null
    ? '…'
    : outcome.kind === 'error'
      ? (outcome.text ?? '')
      : (outcome.text ?? `/${node.name}`)
  return (
    <div
      style={{
        padding: '6px 10px',
        borderRadius: '8px',
        background: 'var(--dsw-alias-bg-module-platform, #f5f6f7)',
        fontSize: '13px',
        lineHeight: '1.5',
      }}
    >
      <strong style={{ whiteSpace: 'nowrap', display: 'block', marginBottom: '2px' }}>/{node.name}</strong>
      <div style={{ overflowX: 'auto' }}>
        <MarkdownText text={label} streaming={false} labels={MARKDOWN_LABELS} />
      </div>
      {childId !== undefined && <Button size="sm" onClick={() => openChild(childId)}>{t('view.open')}</Button>}
    </div>
  )
}
