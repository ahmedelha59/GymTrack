// GymTrack: Settings → Contact support. A subject, a message and, if left on, the technical
// details; it reaches the support account as a message (lib/support.js), and the answer comes
// back in Messages. No screenshots for now: the page says how to send one another way.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Section, Row, Switch, TextArea, Button } from './ui.jsx'
import { SUPPORT_TOPICS, SUPPORT_MAX_TEXT, sendSupport, techInfo } from '../lib/support.js'
import { loadConvs } from '../lib/chat.js'
import { t } from '../lib/i18n.js'

/** What each subject is called. */
export const topicLabel = id => ({
  bug: t('A bug'), question: t('A question'), idea: t('An idea'), proposal: t('A suggestion'), thanks: t('A thank-you'), report: t('A report'),
}[id] || id)

export function supportError(e) {
  switch (e?.data?.code) {
    case 'no-support': return t('Support is not set up yet. Try again later.')
    case 'too-many': return t('You have already sent 5 requests today. Your messages are in Messages.')
    case 'self': return t('This is the support account.')
    case 'missing': return t('Pick a subject and write your message.')
    default: return t('Could not send. Check your connection and try again.')
  }
}

export default function SupportPage() {
  const user = useStore(s => s.user)
  const lang = useStore(s => s.S.lang || '')
  const toast = useUI(s => s.toast)
  const nav = useNavigate()
  const [topic, setTopic] = useState('')
  const [text, setText] = useState('')
  const [withInfo, setWithInfo] = useState(true)
  const [busy, setBusy] = useState(false)
  const info = techInfo(globalThis, lang)

  // A note, not a setting: plain text, so the Settings search does not expect to find it.
  if (!user) return <Section footer={t('Support answers in Messages, so it needs an account.')}>
    <div className="support-text">{t('Sign in to contact support.')}</div>
  </Section>

  const send = async () => {
    if (!topic || !text.trim()) { toast(t('Pick a subject and write your message.')); return }
    setBusy(true)
    try {
      const c = await sendSupport(topic, text.trim(), withInfo ? info : null)
      setText(''); setTopic('')
      toast(t('Sent. The answer will come in Messages.'))
      loadConvs().catch(() => {})
      if (c) nav('/chat/' + c)
    } catch (e) { toast(supportError(e)) }
    setBusy(false)
  }

  return <>
    <Section title={t('Subject')}>
      <div className="support-topics" role="radiogroup" aria-label={t('Subject')}>
        {SUPPORT_TOPICS.map(id => (
          <button key={id} type="button" role="radio" aria-checked={topic === id} className={'chip' + (topic === id ? ' on' : '')} onClick={() => setTopic(id)}>
            {topicLabel(id)}
          </button>
        ))}
      </div>
    </Section>

    <Section title={t('Your message')} footer={t('No screenshots for now: describe what happens in as much detail as you can. To send a picture, ask in your message and we will give you a way to reach us.')}>
      <div className="support-text">
        <TextArea value={text} onChange={e => setText(e.target.value.slice(0, SUPPORT_MAX_TEXT))} rows={6}
          placeholder={topic === 'bug' ? t('What did you do, what happened, and what did you expect?') : t('Write your message')}
          aria-label={t('Your message')} />
      </div>
    </Section>

    <Section footer={withInfo ? `${t('Sent with it:')} GymTrack ${info.version} · ${info.platform} · ${info.installed ? t('installed app') : t('in the browser')} · ${info.screen}` : t('Nothing about your phone is sent.')}>
      <Row icon="info" iconTint="var(--blue)" title={t('Add technical details')} subtitle={t('Helps to fix a bug.')}>
        <Switch checked={withInfo} onChange={setWithInfo} aria-label={t('Add technical details')} />
      </Row>
    </Section>

    <div className="support-send">
      <Button variant="primary" disabled={busy || !topic || !text.trim()} onClick={send}>{busy ? t('Sending…') : t('Send')}</Button>
    </div>
  </>
}
