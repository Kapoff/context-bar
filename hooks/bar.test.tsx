import { expect, test } from 'claude-code/testing'

const BAND = { plugin: 'context-bar', component: 'AbovePrompt', props: { hasSurvey: false } } as const

for (const isCollapsed of [true, false]) {
  test(`band draws on every surface, collapsed=${isCollapsed}`, async ($, on) => {
    on('state.get', ((_: unknown, e: any) => {
      const key = e.key ?? e.ref?.key
      if (key === 'fill') return { value: { value: { tokens: 150_000, window: 220_000 } } }
      if (key === 'collapsed') return { value: { value: isCollapsed } }
      if (key === 'sessionBar' || key === 'sessionAuto') return { value: { value: 'unset' } }
      return { value: { value: false } }
    }) as any)
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ ...BAND, surface } as any)
      const chevron = await ui.find({ type: 'Button', key: 'chevron' } as any)
      expect(chevron).toBeTruthy()
      await ui.unmount()
    }
  })
}

const TEXT = 'ULTRACAVE-REMINDER'
// a compaction keeps at least one message
const SUMMARY = [{ role: 'user', text: 'summary', toolUses: [] }] as any

// What the summarizer is told when a compaction runs, as seen beneath the plugin.
for (const [injectEnabled, expected] of [
  [true, true],
  [false, false],
] as const) {
  test(`compact prompt injection, switch=${injectEnabled}`, { options: { injectEnabled, injectText: TEXT } }, async ($, on) => {
    let seen: string | undefined = 'unset'
    on('session.compact', (_, e: any) => {
      seen = e.instructions
      return { messages: SUMMARY }
    })
    await $.session.compact({ trigger: 'manual', messages: SUMMARY, instructions: 'keep the plan' })
    if (expected) {
      expect(seen).toContain(TEXT)
      expect(seen).toContain('keep the plan')
    } else {
      expect(seen).toBe('keep the plan')
    }
  })
}

test('injection with no other instructions is the text alone', { options: { injectEnabled: true, injectText: TEXT } }, async ($, on) => {
  let seen: string | undefined
  on('session.compact', (_, e: any) => {
    seen = e.instructions
    return { messages: SUMMARY }
  })
  await $.session.compact({ trigger: 'manual', messages: SUMMARY })
  expect(seen).toBe(TEXT)
})

// Auto-compaction hook: a finished review marks the work done; the turn's end compacts with Haiku's focus.
for (const [autoCompact, compacts] of [
  [true, true],
  [false, false],
] as const) {
  test(`review triggers compaction via Haiku, opt-in=${autoCompact}`, { options: { autoCompact, injectEnabled: false } }, async ($, on) => {
    const models: string[] = []
    let compacted = 0
    on('session.messages' as any, () => ({
      value: [{ role: 'user', text: 'implement the feature', toolUses: [] }],
    }) as any)
    on('model.complete', (_, e: any) => {
      models.push(e.model)
      return { value: { isAnswered: true, text: 'Keep: the feature; tests. Drop: old logs.' } } as any
    })
    on('session.compact', (_, e: any) => {
      compacted++
      expect(e.instructions).toContain('Keep: the feature')
      return { messages: SUMMARY }
    })
    on('classic.SubagentStop', () => ({}))
    on('turn.complete', () => ({ text: '' }))
    await ($ as any).classic.SubagentStop({ agent_id: 'a1', agent_type: 'code-reviewer', stop_hook_active: false })
    await ($ as any).turn.complete({ reason: 'answer', answer: 'done', turnId: 't1' })
    expect(compacted).toBe(compacts ? 1 : 0)
    if (compacts) expect(models).toEqual(['claude-haiku-5-5'])
  })
}

// Per-session switches follow the global setting until used, then win over it; the reply says what is in effect.
for (const [autoCompact, first, second] of [
  [true, 'off', 'on'],
  [false, 'on', 'off'],
] as const) {
  test(`/context-bar-auto toggles from the global setting ${autoCompact}`, { options: { autoCompact } }, async ($, on) => {
    on('command.run', () => ({ text: '' }))
    const run = async () => (await ($ as any).command.run({ command: 'context-bar-auto', args: '' })).text as string
    expect(await run()).toContain(first)
    expect(await run()).toContain(second)
  })
}

test('/context-bar hides the bar when the global setting shows it', { options: { barEverywhere: true } }, async ($, on) => {
  on('command.run', () => ({ text: '' }))
  const r = await ($ as any).command.run({ command: 'context-bar', args: '' })
  expect(r.text).toContain('hidden')
})

// Test-run trigger: only a passing runner at the start of the command counts.
for (const [command, isError, compacts] of [
  ['npm test', false, true],
  ['cd app && pytest -q', false, true],
  ['npm test', true, false],
  ['echo pytest', false, false],
  ['grep jest package.json', false, false],
] as const) {
  test(`test run trigger: ${command} error=${isError}`, { options: { autoCompact: true, injectEnabled: false } }, async ($, on) => {
    let compacted = 0
    on('session.messages' as any, () => ({ value: [{ role: 'user', text: 'run the tests', toolUses: [] }] }) as any)
    on('model.complete', () => ({ value: { isAnswered: true, text: 'Keep: tests. Drop: logs.' } }) as any)
    on('session.compact', () => {
      compacted++
      return { messages: SUMMARY }
    })
    on('tool.call', () => (isError ? { result: { stdout: '', stderr: 'fail' }, text: 'fail', isError: true } : { result: { stdout: 'ok', stderr: '' }, text: 'ok' }) as any)
    on('turn.complete', () => ({ text: '' }))
    await ($ as any).tool.call({ tool: 'Bash', command })
    await ($ as any).turn.complete({ reason: 'answer', answer: 'done', turnId: 't1' })
    expect(compacted).toBe(compacts ? 1 : 0)
  })
}
