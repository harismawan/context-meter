import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, TurnUsage } from 'claude-code'

import type { Breakdown, Meter } from '../types'

const PANE = 'context-meter'
const WARN_AT = 80

const meter = atom({ plugin: 'context-meter', key: 'meter' } as const, null, {
  shape: 'meter-1',
})
const breakdown = atom(
  { plugin: 'context-meter', key: 'breakdown' } as const,
  null,
  { shape: 'breakdown-1' },
)
const isHidden = atom({ plugin: 'context-meter', key: 'isHidden' } as const, false)
const warned = atom({ plugin: 'context-meter', key: 'warned' } as const, false)
const isOpen = atom({ plugin: 'context-meter', key: 'isOpen' } as const, false)

const openPane = async ($: EngineInterface) => {
  await refreshBreakdown($)
  const opened = await $.ui.open({
    id: PANE,
    title: 'Context usage',
    closeOnEscape: true,
  })
  await update($, isOpen, () => opened.isPlaced)

  return opened.isPlaced ? 'Context usage pane opened.' : `Context usage pane not shown: ${opened.reason}`
}

const closePane = async ($: EngineInterface) => {
  await update($, isOpen, () => false)
  await $.ui.close({ id: PANE })
}

const fmt = (n: number): string =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(2)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(1)}k`
      : `${n}`

const levelColor = (pct: number): string =>
  pct >= 90 ? 'error' : pct >= 70 ? 'warning' : 'success'

const bar = (pct: number, width: number): string => {
  const filled = Math.max(0, Math.min(width, Math.round((pct / 100) * width)))

  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

const toMeter = (c: SessionContextUsage): Meter => ({
  tokens: c.tokens ?? null,
  window: c.window,
  percent: c.percent ?? null,
})

// Stores a new reading and toasts once when it crosses WARN_AT.
const applyMeter = async ($: EngineInterface, m: Meter) => {
  await update($, meter, () => m)
  const pct = m.percent ?? 0
  if (pct >= WARN_AT && !(await read($, warned))) {
    await update($, warned, () => true)
    $.ui.toast(`Context ${pct}% full. Consider /compact.`)
  }
  if (pct < WARN_AT) {
    await update($, warned, () => false)
  }
}

// The same figure session.measure reports (the input side of the response),
// computed from one step's usage so the meter moves mid-turn.
const fromStep = (u: TurnUsage, window: number): Meter => {
  const tokens = u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens

  return {
    tokens,
    window,
    percent: Math.max(0, Math.min(100, Math.round((tokens / Math.max(1, window)) * 100))),
  }
}

const refreshBreakdown = async ($: EngineInterface) => {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const b = usage.context.breakdown
  const next: Breakdown | null = b
    ? {
        rows: b.categories.map(c => ({
          name: c.name,
          tokens: c.tokens,
          color: c.color,
          kind: c.kind,
        })),
        totalTokens: b.totalTokens,
        maxTokens: b.rawMaxTokens,
        percentage: b.percentage,
        autoCompactThreshold: b.autoCompactThreshold ?? null,
        model: b.modelLabel ?? b.model,
      }
    : null
  await update($, breakdown, () => next)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ctx',
      description: 'Show context window usage of this session in a pane',
    })
    const usage = await $.session.usage()
    await update($, meter, () => toMeter(usage.context))

    return next(e)
  })

  on('command.run', { command: 'ctx' }, async $ => {
    await update($, isHidden, () => false)
    const wasOpen = await read($, isOpen)
    const text = wasOpen
      ? (await closePane($), 'Context usage pane closed.')
      : await openPane($)

    return { text }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) {
      await update($, isOpen, () => false)
    }

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      await applyMeter($, toMeter(e.context))
      if (await read($, isOpen)) {
        await refreshBreakdown($)
      }
    }

    return next(e)
  })

  // session.measure fires only once a turn ends; each main-thread API response
  // inside the turn updates the meter here, so it moves while the turn runs.
  on('turn.step', async function* ($, e, next) {
    const r = yield* next(e)

    if (e.agentId === undefined && r.usage !== null) {
      const window = (await read($, meter))?.window ?? (await $.session.usage()).context.window
      await applyMeter($, fromStep(r.usage, window))
      if (await read($, isOpen)) {
        await refreshBreakdown($)
      }
    }

    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const m = await read($, meter)
    const isQuiet =
      e.surface === 'terminal' ||
      e.props.hasSurvey ||
      m === null ||
      (await read($, isHidden))

    if (isQuiet) {
      return next(e)
    }

    const { Box, Text, Button } = $.ui.resolve(e)
    const open = await read($, isOpen)
    const pct = m.percent ?? 0
    const used = m.tokens === null ? '-' : fmt(m.tokens)

    return (
      <Box flexDirection="row">
        <Text dimColor>ctx </Text>
        <Text color={levelColor(pct)}>{bar(pct, 20)}</Text>
        <Text>
          {' '}
          {m.percent === null ? '--' : `${pct}%`}
        </Text>
        <Text dimColor>
          {' '}
          {used}/{fmt(m.window)} tokens{' '}
        </Text>
        <Button
          key="details"
          label={open ? 'Close details' : 'Details'}
          onPress={() => (open ? closePane($) : openPane($))}
        />
        <Button
          key="hide"
          label="Hide"
          onPress={() => update($, isHidden, () => true)}
        />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const m = await read($, meter)
    const b = await read($, breakdown)
    const width = Math.max(10, Math.min(40, (e.props.bodyColumns ?? 40) - 12))

    const header =
      m === null || m.tokens === null ? (
        <Text dimColor>No API response yet in this window.</Text>
      ) : (
        <Box flexDirection="column">
          <Text>
            <Text color={levelColor(m.percent ?? 0)}>
              {bar(m.percent ?? 0, width)}
            </Text>{' '}
            {m.percent ?? 0}%
          </Text>
          <Text dimColor>
            {fmt(m.tokens)} of {fmt(m.window)} tokens (last API response)
          </Text>
        </Box>
      )

    const rows = (b?.rows ?? []).filter(r => r.tokens > 0)
    const nameWidth = Math.max(8, ...rows.map(r => r.name.length))

    return (
      <Box flexDirection="column">
        {header}
        <Text> </Text>
        {b === null ? (
          <Text dimColor>No breakdown yet.</Text>
        ) : (
          <Box flexDirection="column">
            <Text weight="bold">
              {b.model}: ~{fmt(b.totalTokens)}/{fmt(b.maxTokens)} ({b.percentage}%)
            </Text>
            {rows.map(r => (
              <Text>
                <Text color={r.color}>■ </Text>
                <Text dimColor={r.kind !== 'used'}>
                  {r.name.padEnd(nameWidth)} {fmt(r.tokens).padStart(7)}{' '}
                  {((r.tokens / Math.max(1, b.maxTokens)) * 100).toFixed(1)}%
                </Text>
              </Text>
            ))}
            {b.autoCompactThreshold !== null && (
              <Text dimColor>
                Auto-compact at ~{fmt(b.autoCompactThreshold)} tokens
              </Text>
            )}
            <Text dimColor>Breakdown is a local estimate.</Text>
          </Box>
        )}
        <Text> </Text>
        <Box flexDirection="row">
          <Button key="refresh" label="Refresh" onPress={() => refreshBreakdown($)} />
          <Text> </Text>
          <Button key="close" label="Close" onPress={() => closePane($)} />
        </Box>
        <Text dimColor>Esc or /ctx also closes this pane.</Text>
      </Box>
    )
  })

  // On the terminal the meter sits in the status line, right under the prompt,
  // above whatever status line the person already has.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const m = await read($, meter)
    const rest = await next(e)

    if (m === null || e.props.maxRows < 1) {
      return rest
    }

    const { Box, Text } = $.ui.resolve(e)
    const pct = m.percent ?? 0
    const used = m.tokens === null ? '-' : fmt(m.tokens)

    return (
      <Box flexDirection="column">
        <Box>
          <Text wrap="truncate">
          <Text dimColor>ctx </Text>
          <Text color={levelColor(pct)}>{bar(pct, 20)}</Text>
          <Text> {m.percent === null ? '--' : `${pct}%`}</Text>
          <Text dimColor>
            {' '}
            {used}/{fmt(m.window)} tokens · /ctx for details
          </Text>
          </Text>
        </Box>
        {rest}
      </Box>
    )
  })
}
