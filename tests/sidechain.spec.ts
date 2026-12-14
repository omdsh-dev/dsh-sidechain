import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { CommandDefinition, CommandId, CommandInvocation } from '@deepseek-ai/dsh-commands'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type SessionId } from '@deepseek-ai/dsh-session'
import type { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
import type { SubagentActivationSpec } from '@deepseek-ai/dsh-subagent'
import { apply, type Config } from '../src/index'
import { createSidechainCommands } from '../src/commands'
import { SIDE_BOUNDARY_PROMPT, SIDE_MODE_LINE, SIDE_PERSONA } from '../src/prompts'
import type { SettlementSilence } from '../src/settle-silence'
import {
  formatSideList,
  truncateLabel,
  type SideActivation,
  type SubagentsLike,
} from '../src/side'

const PARENT_ID = 'parent-1' as SessionId
const CHILD_ID = 'child-9' as SessionId

const agent = { session: { id: PARENT_ID } } as never

const DEFAULT_CONFIG: Config = { providerName: 'fork', persona: SIDE_PERSONA }

function makeHarness(config = DEFAULT_CONFIG) {
  const subagents = {
    startActivation: vi.fn<(spec: SubagentActivationSpec) => Promise<SideActivation>>(),
    getProvider: vi.fn().mockReturnValue({ name: config.providerName, inheritsParentContext: true, continuable: true }),
  }
  const projections = { snapshot: vi.fn<SessionProjectionRegistry['snapshot']>(() => ({
    asOfSeq: SessionSeq(0), meta: {}, values: { subagentCatalog: [], sidechainModes: {} },
  })) }
  const reserveChild = vi.fn<SettlementSilence['reserveChild']>(() => CHILD_ID)
  const commands = createSidechainCommands(subagents, config, { reserveChild }, projections)
  return { subagents, commands, reserveChild, projections }
}

function invoke(
  command: CommandDefinition,
  rawInput: string,
  signal = new AbortController().signal,
  attachments: CommandInvocation['attachments'] = [],
) {
  return command.handler({ commandId: 'cmd-test-1' as CommandId, agent, rawInput, attachments, signal })
}

function textOf(block: ContentBlock): string {
  return block.type === 'text' ? block.text : ''
}

function runOf(result: SideActivation['result'] = new Promise(() => {})) {
  return { childId: CHILD_ID, result, dispose: vi.fn(async () => {}) }
}

describe('pinned prompt text', () => {
  it('boundary marks inherited history as reference context only', () => {
    expect(SIDE_BOUNDARY_PROMPT).toContain('Side conversation boundary.')
    expect(SIDE_BOUNDARY_PROMPT).toContain('It is reference context only.')
    expect(SIDE_BOUNDARY_PROMPT).toContain('Only messages submitted after this boundary are active user instructions')
  })

  it('declares the /side vs /btw mode so the child cannot misidentify itself', () => {
    expect(SIDE_MODE_LINE.side).toContain('/side side conversation')
    expect(SIDE_MODE_LINE.side).toContain('continuable thread')
    expect(SIDE_MODE_LINE.btw).toContain('/btw one-shot side question')
    expect(SIDE_MODE_LINE.btw).toContain('Answer once')
  })

  it('persona forbids mutation unless asked and keeps sub-agents off-limits', () => {
    expect(SIDE_PERSONA).toContain('Do not modify files, source, git state, permissions, configuration, or workspace state unless the user explicitly asks')
    expect(SIDE_PERSONA).toContain('Sub-agents are off-limits in this side conversation')
    expect(SIDE_PERSONA).not.toContain('{{')
  })
})

it('accepts attachments and keeps both questions out of the parent log', () => {
  for (const command of makeHarness().commands) {
    expect(command.input).toEqual({ hint: '<question>', attachments: true })
    expect(command.recordInput).toBe(false)
  }
})

describe('/btw (non-blocking one-shot side question)', () => {
  it('starts a one-shot child without waiting for its answer', async () => {
    const { subagents, commands } = makeHarness()
    const run = runOf()
    subagents.startActivation.mockResolvedValue(run)
    const result = await invoke(commands[1]!, '  what is 6*7?  ')

    expect(result).toEqual({ kind: 'success', text: `BTW question started: ${CHILD_ID}.` })
    expect(subagents.startActivation).toHaveBeenCalledTimes(1)
    const [request] = subagents.startActivation.mock.calls[0]!
    expect(request).toMatchObject({
      provider: 'fork', label: 'BTW: what is 6*7?', childId: CHILD_ID, delivery: 'caller', parent: agent,
    })
    expect(textOf(request.prompt[0]!)).toBe([SIDE_BOUNDARY_PROMPT, SIDE_PERSONA, SIDE_MODE_LINE.btw, 'what is 6*7?'].join('\n\n'))
    expect(run.dispose).not.toHaveBeenCalled()
  })

  it('forwards admitted image blocks into the child prompt', async () => {
    const { subagents, commands } = makeHarness()
    subagents.startActivation.mockResolvedValue(runOf())
    const image = {
      type: 'image',
      attachment: {
        attachmentId: 'image-1', mediaType: 'image/png', bytes: 4, width: 1, height: 1,
      },
    } as CommandInvocation['attachments'][number]

    await invoke(commands[1]!, 'describe this', new AbortController().signal, [image])

    const [request] = subagents.startActivation.mock.calls[0]!
    expect(request.prompt).toEqual(expect.arrayContaining([image]))
  })

  it('disposes the run once its result settles (release contract)', async () => {
    const { subagents, commands } = makeHarness()
    const run = runOf(Promise.resolve({ output: [], structured: undefined, stopReason: 'completed' }))
    subagents.startActivation.mockResolvedValue(run)

    const result = await invoke(commands[1]!, 'question')
    expect(result.kind).toBe('success')

    await new Promise(resolve => { setTimeout(resolve, 0) })
    expect(run.dispose).toHaveBeenCalledTimes(1)
  })

  it('disposes even when the child run fails', async () => {
    const { subagents, commands } = makeHarness()
    const run = runOf(Promise.reject(new Error('child crash')))
    subagents.startActivation.mockResolvedValue(run)

    await invoke(commands[1]!, 'question')

    await new Promise(resolve => { setTimeout(resolve, 0) })
    expect(run.dispose).toHaveBeenCalledTimes(1)
  })

  it('rejects an empty question without calling the provider', async () => {
    const { subagents, commands } = makeHarness()
    const result = await invoke(commands[1]!, '   ')

    expect(result).toEqual({ kind: 'error', text: '/btw requires a question: /btw <question>' })
    expect(subagents.startActivation).not.toHaveBeenCalled()
  })

  it('suggests the fork plugin when the provider is missing', async () => {
    const { subagents, commands } = makeHarness()
    subagents.getProvider.mockReturnValue(undefined)

    const result = await invoke(commands[1]!, 'question')

    expect(result.kind).toBe('error')
    expect(result.kind === 'error' && result.text).toContain('provider "fork" is not registered')
    expect(result.kind === 'error' && result.text).toContain('@deepseek-ai/dsh-subagent-fork-in-process')
    expect(subagents.startActivation).not.toHaveBeenCalled()
  })

  it('returns an error result when starting the child fails', async () => {
    const { subagents, commands } = makeHarness()
    subagents.startActivation.mockRejectedValue(new Error('boom'))

    const result = await invoke(commands[1]!, 'question')

    expect(result.kind).toBe('error')
    expect(result.kind === 'error' && result.text).toContain('/btw failed: boom')
  })

  it('rejects external or unseeded providers before starting an unprotected child', async () => {
    const { subagents, commands } = makeHarness()
    subagents.startActivation.mockResolvedValue(runOf())
    for (const provider of [
      { name: 'fork', inheritsParentContext: true },
      { name: 'fork', inheritsParentContext: false, continuable: true },
      { name: 'fork', inheritsParentContext: false, prepareContinuable: vi.fn() },
    ]) {
      subagents.getProvider.mockReturnValue(provider)
      const result = await invoke(commands[1]!, 'question')
      expect(result.kind).toBe('error')
      expect(result.kind === 'error' && result.text).toContain('local fork provider')
    }
    expect(subagents.startActivation).not.toHaveBeenCalled()
  })
})

describe('/side (continuable side thread)', () => {
  it('starts a continuable fork child labeled from the question', async () => {
    const { subagents, commands, reserveChild } = makeHarness()
    subagents.startActivation.mockResolvedValue(runOf())
    const result = await invoke(commands[0]!, '  investigate the plugin  ')

    expect(result).toEqual({ kind: 'success', text: `Side conversation started: ${CHILD_ID}.` })
    expect(reserveChild).toHaveBeenCalledBefore(subagents.startActivation)
    const [spec] = subagents.startActivation.mock.calls[0]!
    expect(spec).toMatchObject({ childId: CHILD_ID, provider: 'fork', label: 'investigate the plugin', parent: agent })
    expect(textOf(spec.prompt[0]!)).toContain(SIDE_MODE_LINE.side)
  })

  it('lists children of the current session through /side list', async () => {
    const { projections, commands } = makeHarness()
    projections.snapshot.mockReturnValue({ asOfSeq: SessionSeq(0), meta: {}, values: {
      subagentCatalog: [
        { id: 'other-child' as SessionId, createdAt: 0, mode: 'continuable', label: 'seams research' },
        { id: CHILD_ID, createdAt: 0, mode: 'continuable', label: 'quick check' },
      ],
      sidechainModes: { [CHILD_ID]: 'btw' },
    } })

    const result = await invoke(commands[0]!, 'list')

    expect(projections.snapshot).toHaveBeenCalledWith({ id: PARENT_ID }, ['subagentCatalog', 'sidechainModes'])
    expect(result.kind).toBe('success')
    const text = result.kind === 'success' ? result.text : ''
    expect(text).toContain('[side] seams research')
    expect(text).toContain('[btw] quick check')
  })

  it('reports an empty catalog', async () => {
    const { commands } = makeHarness()

    const result = await invoke(commands[0]!, 'ls')

    expect(result).toEqual({ kind: 'success', text: 'No side conversations yet. Start one with /side <question>.' })
  })

  it('reports an unavailable catalog instead of claiming there are no children', async () => {
    const { projections, commands } = makeHarness()
    projections.snapshot.mockReturnValue({ asOfSeq: SessionSeq(0), meta: {}, values: {} })
    const result = await invoke(commands[0]!, 'list')
    expect(result.kind).toBe('error')
    expect(result.text).toContain('catalog projection is not available')
  })
})

it('preserves the legacy activation request for previously supported hosts', async () => {
  const { subagents, projections, reserveChild } = makeHarness()
  subagents.getProvider.mockReturnValue({ name: 'fork', inheritsParentContext: true, prepareContinuable: vi.fn() })
  const legacy = { ...subagents, listChildren: vi.fn() }
  const commands = createSidechainCommands(legacy, DEFAULT_CONFIG, { reserveChild }, projections)
  for (const command of commands) {
    const activation = runOf()
    legacy.startActivation.mockResolvedValue(activation)
    expect((await invoke(command, 'legacy question')).kind).toBe('success')
    expect(legacy.startActivation).toHaveBeenLastCalledWith(expect.objectContaining({
      childId: CHILD_ID, provider: 'fork', delivery: 'caller',
      request: { parent: agent, prompt: expect.arrayContaining([
        expect.objectContaining({ type: 'text', text: expect.stringContaining('legacy question') }),
      ]) },
    }))
  }
})

describe('text helpers', () => {
  it('builds one-line labels from question prefixes', () => {
    expect(truncateLabel('  multiple   spaces  ')).toBe('multiple spaces')
    expect(truncateLabel('')).toBe('')
    expect(truncateLabel('🙂'.repeat(60))).toContain('…')
  })

  it('formats mixed entries without a mode projection', () => {
    const text = formatSideList([
      { id: CHILD_ID, createdAt: 0, mode: 'one-shot' },
      { id: 'other-child' as SessionId, createdAt: 0, mode: 'continuable', label: 'named side' },
    ])
    expect(text).toContain('[btw] (one-shot)')
    expect(text).toContain('[side] named side')
  })
})

it('waits for the mode projection before registering commands', async ({ onTestFinished }) => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-sidechain-spec-'))
  vi.stubEnv('DSH_HOME', home)
  onTestFinished(() => {
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  })
  let resolveReady!: () => void
  const ready = new Promise<void>(resolve => { resolveReady = resolve })
  const registered: CommandDefinition[] = []
  const ctx = {
    sessionProjections: { register: () => ready },
    agents: { list: () => [] },
    on: vi.fn(() => () => {}),
    effect: (execute: () => () => void) => execute(),
    inject: (_deps: string[], callback: (inner: { commands: { register: (definition: CommandDefinition) => void } }) => void) => {
      callback({ commands: { register: definition => { registered.push(definition) } } })
    },
  }
  const loading = apply(ctx as never, DEFAULT_CONFIG)
  expect(registered).toEqual([])
  resolveReady()
  const dispose = await loading
  expect(registered.map(definition => definition.name)).toEqual(['side', 'btw'])
  dispose()
})

it('keeps an empty persona out of the fork boundary', async () => {
  const { commands, subagents } = makeHarness({ ...DEFAULT_CONFIG, persona: '' })
  subagents.startActivation.mockResolvedValue(runOf())
  await invoke(commands[1]!, 'question')
  const [request] = subagents.startActivation.mock.calls[0]!
  expect(textOf(request.prompt[0]!)).toBe([SIDE_BOUNDARY_PROMPT, SIDE_MODE_LINE.btw, 'question'].join('\n\n'))
})
