import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import { createSettlementSilence } from '../src/settle-silence'

const OTHER = '22222222-2222-4222-8222-222222222222' as SessionId

function notice(sender: string, kind: 'agent-message' | 'subagent-report' | 'subagent-settled' = 'subagent-settled'): UserMessage {
  return {
    role: 'user',
    content: [{ type: 'text', text: 'Background subagent finished.' }],
    source: { kind, form: 'notice', senderSessionId: sender },
  } as unknown as UserMessage
}

function userMessage(text: string): UserMessage {
  return {
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  } as unknown as UserMessage
}

function fakeAgent(): Agent & { delivered: { method: string; message: UserMessage }[] } {
  const delivered: { method: string; message: UserMessage }[] = []
  return {
    session: { id: OTHER },
    delivered,
    followup(message: UserMessage) { delivered.push({ method: 'followup', message }) },
    steer(message: UserMessage) { delivered.push({ method: 'steer', message }) },
    inject(message: UserMessage) { delivered.push({ method: 'inject', message }) },
  } as unknown as Agent & { delivered: { method: string; message: UserMessage }[] }
}

function setup(liveAgents: Agent[] = []) {
  const created = { handler: undefined as ((payload: { agent: Agent }) => void) | undefined }
  const dispose = vi.fn()
  const ctx = {
    agents: { list: () => liveAgents },
    on: (name: string, handler: unknown) => {
      if (name === 'agent/created') created.handler = handler as (payload: { agent: Agent }) => void
      return dispose
    },
  }
  return { silence: createSettlementSilence(ctx as never), created, dispose }
}

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-sidechain-silence-'))
  vi.stubEnv('DSH_HOME', home)
  return () => {
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  }
})

describe('createSettlementSilence', () => {
  it.each(['followup', 'steer', 'inject'] as const)(
    'drops a recorded side child before parent.%s writes it to the inbox',
    (method) => {
      const { silence } = setup()
      const parent = fakeAgent()
      const childId = silence.reserveChild(parent)
      parent[method](notice(childId))
      expect(parent.delivered).toEqual([])
    },
  )

  it.each(['agent-message', 'subagent-report'] as const)('also drops %s from a recorded side child', (kind) => {
    const { silence } = setup()
    const parent = fakeAgent()
    const childId = silence.reserveChild(parent)
    parent.followup(notice(childId, kind))
    expect(parent.delivered).toEqual([])
  })

  it('passes ordinary messages and notices from unregistered children', () => {
    const { silence } = setup()
    const parent = fakeAgent()
    silence.reserveChild(parent)
    parent.followup(userMessage('继续干活'))
    parent.steer(notice(OTHER))
    expect(parent.delivered).toEqual([
      { method: 'followup', message: userMessage('继续干活') },
      { method: 'steer', message: notice(OTHER) },
    ])
  })

  it('patches future parent agents so persisted child ids stay silent after restart', () => {
    const first = setup()
    const original = fakeAgent()
    const childId = first.silence.reserveChild(original)
    first.silence.dispose()

    const restarted = setup()
    const resumedParent = fakeAgent()
    restarted.created.handler?.({ agent: resumedParent })
    resumedParent.followup(notice(childId))
    resumedParent.steer(notice(childId, 'agent-message'))
    expect(resumedParent.delivered).toEqual([])
  })

  it('patches parents that are already live when the plugin loads', () => {
    const first = setup()
    const childId = first.silence.reserveChild(fakeAgent())
    first.silence.dispose()

    const liveParent = fakeAgent()
    setup([liveParent])
    liveParent.followup(notice(childId))
    expect(liveParent.delivered).toEqual([])
  })

  it('restores patched delivery methods and removes the created listener on dispose', () => {
    const { silence, dispose } = setup()
    const parent = fakeAgent()
    const childId = silence.reserveChild(parent)
    silence.dispose()
    parent.followup(notice(childId))
    expect(parent.delivered).toEqual([{ method: 'followup', message: notice(childId) }])
    expect(dispose).toHaveBeenCalledTimes(1)
  })
})

describe('durable child-id registry', () => {
  it('rejects corrupt identity data and refuses to reserve a child when its identity cannot be saved', () => {
    const path = join(process.env.DSH_HOME!, 'sidechain-children.json')
    writeFileSync(path, '{')
    expect(() => setup()).toThrow()
    writeFileSync(path, '[42]')
    expect(() => setup()).toThrow()
    writeFileSync(path, '[]')
    const { silence } = setup()
    const blockedHome = join(process.env.DSH_HOME!, 'blocked')
    mkdirSync(join(blockedHome, 'sidechain-children.json'), { recursive: true })
    vi.stubEnv('DSH_HOME', blockedHome)
    expect(() => silence.reserveChild(fakeAgent())).toThrow()
    silence.dispose()
  })
})
