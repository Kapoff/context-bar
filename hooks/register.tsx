import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Fill } from '../types'

// Context bar: tokens in the live window, levels at 120k / 150k / 200k (same as the Stop-hook toast).
// Chevron toggles; collapsed = chevron + bare full-width bar, no text, (remembered across sessions via $.store).
// Compact button: Haiku reads the RECENT conversation (texts + tool names, no tool output) and drafts
// "/compact <focus>" into the prompt box. Nothing is sent; the person reviews and presses Enter.
// $.model.complete sends no tools, MCP connectors, plugins, history or session system prompt:
// only the CLI identity block, SYSTEM below and the excerpt.

const fill = atom({ plugin: 'context-bar', key: 'fill' } as const, null)
const busy = atom({ plugin: 'context-bar', key: 'busy' } as const, false)
const collapsed = atom({ plugin: 'context-bar', key: 'collapsed' } as const, false)

// per-session override of the global setting: 'unset' follows it, 'on' / 'off' win
const sessionBar = atom({ plugin: 'context-bar', key: 'sessionBar' } as const, 'unset')
const sessionAuto = atom({ plugin: 'context-bar', key: 'sessionAuto' } as const, 'unset')
const pendingDone = atom({ plugin: 'context-bar', key: 'pendingDone' } as const, false)

// Warning levels, injection and auto-compaction come from the plugin's userConfig (settings section).
type Opts = { soft: number; red: number; defcon: number }
const num = (v: unknown, d: number) => (typeof v === 'number' && v > 0 ? v : d)
const optsOf = (o: Readonly<Record<string, unknown>>): Opts => ({
  soft: num(o.warnYellow, 120_000),
  red: num(o.warnRed, 150_000),
  defcon: num(o.warnDefcon, 200_000),
})
// a test runner at the start of the command or of a chained part: not `echo pytest` or `grep jest`
const TEST_CMD = /(^|&&|;)\s*(npx\s+|python3?\s+-m\s+)?((npm|pnpm|yarn|bun)\s+(run\s+)?test|vitest|jest|pytest|cargo\s+test|go\s+test|claude\s+plugin\s+test)\b/
const MAX_CHARS = 40_000 // ~10k tokens: the recent tail only; older work is what compaction may drop
const MAX_MSGS = 40

const SYSTEM = `You write the focus argument for Claude Code's /compact command: what the compactor must KEEP
and may DROP. Not a summary. Base it on the latest user requests in the excerpt.
Output one line, at most 30 words, exactly this form:
Keep: <phrase>; <phrase>; <phrase>. Drop: <phrase>; <phrase>.
3 to 5 Keep phrases, 1 to 3 Drop phrases, each at most 6 words, naming categories, not details.
Example: Keep: context-bar mod code and paths; collapsed-bar UI requirements; MSIX registry gotcha. Drop: finished toast debugging; raw tool output.
No status, no progress, no parentheses, no invented facts. Output the line only, without "/compact".`

const level = (t: number, o: Opts) => (t >= o.defcon ? 3 : t >= o.red ? 2 : t >= o.soft ? 1 : 0)
const colorOf = (t: number, o: Opts) => ['subtle', 'warning', 'error', 'error'][level(t, o)] ?? 'subtle'
const k = (n: number) => `${Math.round(n / 1000)}k`
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + ' …' : s)

async function measure($: EngineInterface) {
  const { context } = await $.session.usage()
  if (context.tokens === undefined) return
  // bar scale = auto-compact point when set (CLAUDE_CODE_AUTO_COMPACT_WINDOW), else the model window
  const ac = Number(await $.env.get('CLAUDE_CODE_AUTO_COMPACT_WINDOW'))
  const window = ac > 0 && ac < context.window ? ac : context.window
  const f: Fill = { tokens: context.tokens, window }
  await update($, fill, () => f)
}

async function toggle($: EngineInterface) {
  const v = !(await read($, collapsed))
  await update($, collapsed, () => v)
  await $.store.set('collapsed', v)
}

// Shared by the Compact button and the auto-compaction: Haiku drafts the "Keep: … Drop: …" focus line.
// Returns the focus text, '' when the model failed, or null when there is nothing to summarize.
async function draftFocus($: EngineInterface, model: string): Promise<{ focus: string } | { failed: string } | null> {
  const msgs = (await $.session.messages()).slice(-MAX_MSGS)
  const lines: string[] = []
  for (const m of msgs) {
    const tools = [...new Set(m.toolUses.map(t => t.tool))].join(', ')
    const body = clip(m.text ?? '', m.role === 'user' ? 1500 : 600)
    if (!body && !tools) continue
    lines.push(`${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${body}${tools ? ` [tools: ${tools}]` : ''}`)
  }
  let text = lines.join('\n')
  if (text.length > MAX_CHARS) text = text.slice(-MAX_CHARS)
  if (!text) return null
  const r = await $.model.complete({
    model,
    system: SYSTEM,
    prompt: `<excerpt>\n${text}\n</excerpt>\nWrite the focus line.`,
    maxTokens: 80,
    effort: 'low',
    timeoutMs: 60_000,
  })
  if (!r.isAnswered) return { failed: String(r.reason) }
  return { focus: r.text.trim().replace(/^\/compact\s*/i, '').replace(/\s*\n+\s*/g, ' ') }
}

async function draftCompact($: EngineInterface) {
  if (await read($, busy)) return
  await update($, busy, () => true)
  try {
    const d = await draftFocus($, 'haiku')
    if (d === null) {
      $.ui.toast('Context bar: nothing to summarize yet')
      return
    }
    if ('failed' in d) {
      $.ui.toast(`Context bar: Haiku failed (${d.failed}); plain /compact filled`)
      await $.prompt.fill({ text: '/compact ' })
      return
    }
    await $.prompt.fill({ text: `/compact ${d.focus}` })
  } finally {
    await update($, busy, () => false)
  }
}

// Auto-compaction: same focus drafting as the button, then the same compaction /compact makes.
async function autoCompact($: EngineInterface, model: string) {
  if (await read($, busy)) return
  await update($, busy, () => true)
  try {
    const d = await draftFocus($, model)
    if (d === null) return
    const instructions = 'focus' in d ? d.focus : undefined
    await $.session.compact(instructions ? { instructions } : undefined)
    $.ui.toast('Context bar: auto-compacted')
  } catch {
    // a turn started meanwhile, or the compaction failed: leave the conversation as it is
    $.ui.toast('Context bar: auto-compact failed')
  } finally {
    await update($, busy, () => false)
  }
}

export const register: Register = (on, options) => {
  const o = optsOf(options)
  const injectText = typeof options.injectText === 'string' ? options.injectText.trim() : ''
  const autoModel =
    typeof options.autoCompactModel === 'string' && options.autoCompactModel
      ? options.autoCompactModel
      : 'claude-haiku-5-5'

  // 1. injection: every compaction (button, /compact, auto, plugin) carries the configured text
  on('session.compact', async ($, e, next) => {
    if (options.injectEnabled === false || !injectText) return next(e)
    const base = e.instructions?.trim()
    return next({ ...e, instructions: base ? `${base}\n\n${injectText}` : injectText })
  })

  // 2. a finished review or a passing test run marks the work done; compaction runs once the turn is over
  on('classic.SubagentStop', async ($, e, next) => {
    if (/review/i.test(e.agent_type)) await update($, pendingDone, () => true)
    return next(e)
  })
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const r = await next(e)
    if (!r.deny && !r.isError && TEST_CMD.test(String((e as { command?: string }).command ?? ''))) {
      await update($, pendingDone, () => true)
    }
    return r
  })
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    // an interrupted turn keeps the flag: the review is still unanswered
    if (e.reason === 'answer' && (await read($, pendingDone))) {
      await update($, pendingDone, () => false)
      const sa = await read($, sessionAuto)
      if (sa === 'unset' ? options.autoCompact === true : sa === 'on') await autoCompact($, autoModel)
    }
    return r
  })

  // 4/2. per-session switches
  on('command.run', { command: 'context-bar' }, async $ => {
    const s = await read($, sessionBar)
    const v = s === 'unset' ? options.barEverywhere === false : s === 'off'
    await update($, sessionBar, () => (v ? 'on' : 'off'))
    return { text: `Context bar ${v ? 'shown' : 'hidden'} for this session.` }
  })
  on('command.run', { command: 'context-bar-auto' }, async $ => {
    const s = await read($, sessionAuto)
    const v = s === 'unset' ? options.autoCompact !== true : s === 'off'
    await update($, sessionAuto, () => (v ? 'on' : 'off'))
    return { text: `Auto-compaction after review/tests ${v ? 'on' : 'off'} for this session.` }
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'context-bar', description: 'Toggle the context bar for this session' })
    await $.command.register({
      name: 'context-bar-auto',
      description: 'Toggle auto-compaction after review/tests for this session',
    })
    const r = await next(e)
    await update($, pendingDone, () => false)
    const c = (await $.store.get('collapsed')) === true
    await update($, collapsed, () => c)
    await update($, busy, () => false)
    await measure($)
    return r
  })

  on('session.measure', async ($, e, next) => {
    const r = await next(e)
    await measure($)
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const f = await read($, fill)
    const sb = await read($, sessionBar)
    const barOn = sb === 'unset' ? options.barEverywhere !== false : sb === 'on'
    if (e.props.hasSurvey || f === null || !barOn) return next(e)
    const isBusy = await read($, busy)
    const isCollapsed = await read($, collapsed)
    const ui = $.ui.resolve(e)
    const { Box, Button, Progress, Text } = ui
    const lv = level(f.tokens, o)
    const color = colorOf(f.tokens, o)
    const pct = Math.max(0, Math.min(100, Math.round((f.tokens / f.window) * 100)))
    const figures = `${k(f.tokens)} / ${k(f.window)} (${pct}%)`
    const label = ['Context', 'Context: wrap up soon', 'Context: compact now', 'Context: DEFCON 1'][lv] ?? 'Context'
    const chevron = (
      <Button key="chevron" plain dimColor label={isCollapsed ? '›' : '⌄'} onPress={() => toggle($)} />
    )

    if (isCollapsed) {
      // no text. Terminal: one row of Boxes; desktop: button + 4px track
      if (!('Svg' in ui)) {
        return (
          <Box flexDirection="row" gap="sm" alignItems="center">
            {chevron}
            <Box flexGrow={1} flexDirection="row" height={1}>
              {/* real glyphs: an empty Box with only a background paints nothing in the terminal */}
              <Box width={`${pct}%`} height={1} overflow="hidden">
                <Text color={lv === 0 ? 'claude' : color} wrap="clip">{'█'.repeat(300)}</Text>
              </Box>
              <Box flexGrow={1} height={1} overflow="hidden">
                <Text color="subtle" wrap="clip">{'░'.repeat(300)}</Text>
              </Box>
            </Box>
          </Box>
        )
      }
      // invisible one-row frame (~20px) centers a 4px track (20% of it); plain Boxes stretch to full width. The band card is the app's
      const hex = ['#9a9a9a', '#e5a50a', '#f07178', '#f07178'][lv] ?? '#9a9a9a'
      return (
        <Box flexDirection="row" gap="sm" alignItems="center">
          {chevron}
          <Box flexGrow={1} height={1} flexDirection="column" justifyContent="center">
            <Box width="100%" height="20%" flexDirection="row" backgroundColor="#3c3c3c">
              <Box width={`${pct}%`} height="100%" backgroundColor={hex} />
            </Box>
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="row" gap="sm" alignItems="center">
        {chevron}
        <Box flexGrow={1}>
          <Progress label={label} value={f.tokens} max={f.window} valueText={figures} color={color} />
        </Box>
        <Button key="compact" plain label={isBusy ? 'Drafting…' : 'Compact'} onPress={() => draftCompact($)} />
      </Box>
    )
  })
}
