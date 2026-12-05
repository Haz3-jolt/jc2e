// The menu setting "Table talk" (components/TableTalkSetting.tsx + agents/talk_mode.ts).
import { describe, expect, it } from 'vitest'
import { renderToString } from 'preact-render-to-string'
import { DEFAULT_TALK_MODE, isTalkMode, setAgentsPresent, setTableTalkMode, TALK_MODE_INFO, tableTalkMode, talkSetting } from '../src/agents/talk_mode.js'
import { TableTalkSetting } from '../src/components/TableTalkSetting.js'

describe('Table talk setting', () => {
  it('defaults to normal, lists the three modes and marks the current one', () => {
    expect(DEFAULT_TALK_MODE).toBe('normal')
    expect(tableTalkMode()).toBe('normal')
    const html = renderToString(<TableTalkSetting />)
    for (const label of ['Quiet', 'Normal', 'Lively']) expect(html).toContain(label)
    expect(html).toMatch(/aria-checked="true"[^>]*class="on"[^>]*>Normal|class="on"[^>]*aria-checked="true"[^>]*>Normal/)
    expect(html).toContain(TALK_MODE_INFO.normal.blurb)
  })
  it('changing it updates the store the negotiation reads, and rejects junk', () => {
    setTableTalkMode('lively')
    expect(tableTalkMode()).toBe('lively')
    expect(renderToString(<TableTalkSetting />)).toContain(TALK_MODE_INFO.lively.blurb)
    setTableTalkMode('quiet')
    expect(talkSetting.get().mode).toBe('quiet')
    setTableTalkMode('nonsense' as never)
    expect(tableTalkMode()).toBe('quiet')
    expect(isTalkMode('lively')).toBe(true)
    expect(isTalkMode('LIVELY')).toBe(false)
    setTableTalkMode('normal')
  })
  it('is hidden when the running game has no AI players', () => {
    setAgentsPresent(false)
    expect(renderToString(<TableTalkSetting />)).toBe('')
    setAgentsPresent(true)
    expect(renderToString(<TableTalkSetting />)).toContain('Table talk')
  })
})
