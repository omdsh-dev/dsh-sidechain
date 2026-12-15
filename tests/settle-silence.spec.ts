import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import { createSettlementSilence } from '../src/settle-silence'

const OTHER = '22222222-2222-4222-8222-222222222222' as SessionId

function notice(senderSessionId: SessionId, kind: 'agent-message' | 'subagent-settled' = 'subagent-settled'): UserMessage {
  const summary = 'Background subagent finished.'
  return createUserMessage({
    content: [{ type: 'text', text: summary }],
    source: kind === 'agent-message'
      ? { kind, form: 'relay', senderSessionId }
      : { kind, form: 'notice', summary, senderSessionId },
  })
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

  it('passes ordinary messages and notices from unregistered children', () => {
    const { silence } = setup()
    const parent = fakeAgent()
    silence.reserveChild(parent)
    const user = createUserMessage({ content: [{ type: 'text', text: '继续干活' }], source: { kind: 'user' } })
    const other = notice(OTHER)
    parent.followup(user)
    parent.steer(other)
    expect(parent.delivered).toEqual([
      { method: 'followup', message: user },
      { method: 'steer', message: other },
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
    const message = notice(childId)
    parent.followup(message)
    expect(parent.delivered).toEqual([{ method: 'followup', message }])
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
