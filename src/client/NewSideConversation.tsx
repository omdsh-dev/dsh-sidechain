import { useEffect, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { Button, IconBranchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { SIDE_DEFINITION_ID, sideCommandResult } from '../command-result.ts'
import { NS } from './locales.ts'
import { nativeChildAddress } from './native-sidebar.tsx'

interface NewSideActions {
  start(message: string, signal: AbortSignal): Promise<SessionId>
}

export function installNewSideConversation(ctx: Context): void {
  const id = '@dsh-external/dsh-sidechain'
  const t = ctx.locale.bind(NS)
  const title = () => t('new.title')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id, kind: 'sidechain', keepMounted: true, title,
    guide: [{ id: 'new', order: 30, title, description: () => t('new.description'), icon: IconBranchOutlineRegular }],
  }), 'dsh-sidechain: new conversation')
  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: id, locale: NS,
    inject: (sessionId: SessionId): NewSideActions => ({
      async start(message, signal) {
        const catalog = await ctx.remote.commands.list(sessionId)
        if (!catalog.ok) throw new Error(catalog.error.message)
        const command = catalog.value.find(entry => entry.definitionId === SIDE_DEFINITION_ID)
        if (!command) throw new Error(t('view.error'))
        signal.throwIfAborted()
        const reply = await ctx.remote.commands.execute(sessionId, `/${command.name} -- ${message}`, [], signal)
        if (!reply.ok) throw new Error(reply.error.message)
        const result = reply.value?.result
        if (result?.kind === 'error') throw new Error(result.text)
        const child = sideCommandResult(result ?? null)
        if (child?.mode !== 'side') throw new Error(t('view.error'))
        return child.childId
      },
    }),
  }, NewSideConversation))
}

function NewSideConversation({ sessionId, useTabInfo, start, t }:
  PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<typeof NS> & NewSideActions): React.JSX.Element {
  const { tab } = useTabInfo()
  const input = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (tab.visible && !sending) input.current?.focus()
  }, [tab.visible, sending])

  async function send() {
    if (sending || !message.trim()) return
    setSending(true)
    setError('')
    try {
      const childId = await start(message.trim(), tab.signal)
      if (tab.signal.aborted) return
      tab.actions.openResource(nativeChildAddress(sessionId, childId), { replaceTab: true })
      tab.actions.close()
    } catch (cause) {
      if (tab.signal.aborted) return
      setError(cause instanceof Error ? cause.message : t('view.error'))
      setSending(false)
    }
  }

  return (
    <div style={{ display: 'flex', flex: 1, padding: 20, overflow: 'auto' }}>
      <div style={{ width: '100%', maxWidth: 440, margin: 'auto', display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18 }}>
          <IconBranchOutlineRegular size={22} /><strong>{t('new.title')}</strong>
        </div>
        <div style={{ color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.5 }}>{t('new.context')}</div>
        <textarea
          ref={input} rows={4} aria-label={t('new.message')} placeholder={t('new.message')}
          value={message} readOnly={sending} onChange={event => setMessage(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            void send()
          }}
          style={{
            font: 'inherit', lineHeight: 1.5, color: 'inherit', background: 'var(--dsw-alias-bg-layer-1)',
            resize: 'vertical', minWidth: 0, padding: 12, borderRadius: 12, border: '1px solid var(--dsw-alias-border-l1)',
          }}
        />
        {error && <div role="alert" style={{ overflowWrap: 'anywhere' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>{t('new.newline')}</span>
          <Button variant="primary" disabled={sending || !message.trim()} onClick={() => void send()}>
            {t(sending ? 'new.sending' : 'new.send')}
          </Button>
        </div>
      </div>
    </div>
  )
}
