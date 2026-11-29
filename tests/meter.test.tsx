import { expect, test } from 'claude-code/testing'

const USAGE = {
  startedAt: 0,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [],
}

const BAND = {
  plugin: 'context-meter',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    columns: 100,
  },
} as const

test('off the terminal the band shows the context fill', async ($, on) => {
  on('command.register', () => ({ value: { command: 'ctx' } }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  expect((await ui.find({ type: 'Text', text: /42%/ }))?.text).toBe(' 42%')
  expect((await ui.find({ type: 'Text', text: /tokens/ }))?.text).toContain(
    '84.0k/200.0k tokens',
  )
  await ui.unmount()
})

test('on the terminal the meter sits in the status line, above the old line', async ($, on) => {
  on('command.register', () => ({ value: { command: 'ctx' } }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>old status line</Text>
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const band = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  expect(await band.find({ type: 'Text', text: /42%/ })).toBeFalsy()
  await band.unmount()

  const ui = await $.ui.mount({
    plugin: 'context-meter',
    component: 'StatusLine',
    surface: 'terminal',
    props: { text: 'old', isManaged: false, isWorking: false, maxRows: 5, columns: 100 },
  } as never)
  expect((await ui.find({ type: 'Text', text: /84\.0k\/200\.0k/ }))?.text).toContain('42%')
  expect(await ui.find({ type: 'Text', text: /old status line/ })).toBeTruthy()
  await ui.unmount()
})

test('each main-thread API response moves the meter before the turn ends', async ($, on) => {
  on('command.register', () => ({ value: { command: 'ctx' } }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'tool_use',
      // A subagent's response is its own window, far smaller than main's.
      usage:
        e.agentId === undefined
          ? {
              input_tokens: 2000,
              cache_creation_input_tokens: 8000,
              cache_read_input_tokens: 110_000,
              output_tokens: 500,
              model: 'claude-opus-5-5',
            }
          : {
              input_tokens: 5000,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 0,
              output_tokens: 10,
              model: 'claude-haiku-5-5',
            },
    } as never
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const step = async (input: Parameters<typeof $.turn.step>[0]) => {
    const stream = $.turn.step(input)
    for await (const _ of stream) {
      // drain the chunks so the step settles
    }

    return stream.result
  }

  const status = () =>
    $.ui.mount({
      plugin: 'context-meter',
      component: 'StatusLine',
      surface: 'terminal',
      props: { text: null, isManaged: false, isWorking: true, maxRows: 5, columns: 100 },
    } as never)

  await step({ turnId: 't1', index: 1, model: 'opus', messageCount: 5 })
  const ui = await status()
  expect((await ui.find({ type: 'Text', text: /120\.0k\/200\.0k/ }))?.text).toContain('60%')
  await ui.unmount()

  // The subagent's step leaves the meter where main's put it.
  await step({ turnId: 't2', index: 0, model: 'haiku', messageCount: 1, agentId: 'a1' })
  const after = await status()
  expect(await after.find({ type: 'Text', text: /120\.0k\/200\.0k/ })).toBeTruthy()
  await after.unmount()
})

const STATUS = {
  plugin: 'context-meter',
  component: 'StatusLine',
  surface: 'terminal',
  props: { text: null, isManaged: false, isWorking: true, maxRows: 5, columns: 100 },
} as const

// A main-thread step that streams `pieces` text chunks of 400 characters each
// (about 100 tokens apiece), then stops with `usage`.
const streamingStep = (pieces: number, usage: unknown) =>
  async function* (_: unknown, e: { turnId: string; index: number }) {
    for (let i = 0; i < pieces; i++) {
      yield { kind: 'text', index: 0, text: 'x'.repeat(400) } as never
    }
    yield { kind: 'stop', stopReason: usage ? 'end_turn' : null, usage } as never

    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: usage ? 'end_turn' : null,
      usage,
    } as never
  }

test('the meter grows with an estimate while the response streams', async ($, on) => {
  on('command.register', () => ({ value: { command: 'ctx' } }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on(
    'turn.step',
    streamingStep(10, {
      input_tokens: 1000,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 90_000,
      output_tokens: 1000,
      model: 'claude-opus-5-5',
    }),
  )

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 3 })
  let texts = 0
  for await (const chunk of stream) {
    if (chunk.kind === 'text' && ++texts === 10) {
      // 84k before the request, plus ~1000 tokens streamed so far.
      const mid = await $.ui.mount(STATUS as never)
      expect((await mid.find({ type: 'Text', text: /tokens/ }))?.text).toContain('~85.0k/200.0k')
      await mid.unmount()
    }
  }
  await stream.result

  // The response's own figure replaces the estimate.
  const done = await $.ui.mount(STATUS as never)
  const line = (await done.find({ type: 'Text', text: /tokens/ }))?.text
  expect(line).toContain('91.0k/200.0k')
  expect(line).not.toContain('~')
  await done.unmount()
})

test('a response that brings no usage puts the meter back where it was', async ($, on) => {
  on('command.register', () => ({ value: { command: 'ctx' } }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.step', streamingStep(10, null))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 3 })
  for await (const _ of stream) {
    // drain
  }
  await stream.result

  const ui = await $.ui.mount(STATUS as never)
  const line = (await ui.find({ type: 'Text', text: /tokens/ }))?.text
  expect(line).toContain('84.0k/200.0k')
  expect(line).not.toContain('~')
  await ui.unmount()
})

test('the pane lists the breakdown rows', async ($, on) => {
  on('command.register', () => ({ value: { command: 'ctx' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  let closed = ''
  on('ui.close', (_, e) => {
    closed = e.id

    return { value: undefined } as never
  })
  on('session.usage', (_, e) => ({
    value: {
      ...USAGE,
      context: {
        ...USAGE.context,
        breakdown: e?.breakdown
          ? ({
              categories: [
                { name: 'System prompt', tokens: 3000, color: 'promptBorder', isDeferred: false, kind: 'used' },
                { name: 'Messages', tokens: 80_000, color: 'claude', isDeferred: false, kind: 'used' },
                { name: 'Free space', tokens: 117_000, color: 'inactive', isDeferred: false, kind: 'free' },
              ],
              totalTokens: 83_000,
              maxTokens: 200_000,
              rawMaxTokens: 200_000,
              percentage: 42,
              model: 'claude-opus-5-5',
              modelLabel: 'Opus 5.5',
              autoCompactThreshold: 167_000,
            } as never)
          : undefined,
      },
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'ctx', args: '' } as never)

  const ui = await $.ui.mount({
    plugin: 'context-meter',
    component: 'Pane',
    requestId: 'context-meter',
    surface: 'terminal',
    props: {
      title: 'Context usage',
      isFocused: false,
      bodyColumns: 60,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  } as never)

  expect((await ui.find({ type: 'Text', text: /Messages/ }))?.text).toContain('80.0k')
  expect((await ui.find({ type: 'Text', text: /Opus 5.5/ }))?.text).toContain('42%')
  await ui.unmount()

  const out = await $.command.run({ command: 'ctx', args: '' } as never)
  expect(closed).toBe('context-meter')
  expect(JSON.stringify(out)).toContain('closed')
})
