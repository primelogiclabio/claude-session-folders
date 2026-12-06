import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const PLUGIN = 'session-folders'
const START = '/work/app'

const PANE = {
  plugin: PLUGIN,
  component: 'Pane',
  requestId: 'session-folders',
  props: {
    title: 'Session folders',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } } as const

type Dir = { path: string; source: string }

// Nothing sits beneath the plugin: these hooks stand for the engine. `dirs`
// is the engine's folder list, `undefined` for a host that serves none.
function engine(on: On, list: { dirs: Dir[] | undefined }, opened: string[] = []) {
  on('command.register', () => ({ value: { command: 'folders' } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('ui.close', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('state.get', { plugin: 'engine', key: 'rules' }, () => ({
    value: { value: list.dirs === undefined ? undefined : { rules: [], directories: list.dirs }, version: 1 },
  }))
}

test('the pane lists the start folder and the added folders, on every surface', async ($, on) => {
  engine(on, {
    dirs: [
      { path: START, source: 'session' },
      { path: '/work/lib', source: 'cli' },
      { path: '/work/docs', source: 'command' },
    ],
  })
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: /folders?$/ }))?.text).toBe('3 folders')
    expect(await ui.find({ type: 'Text', text: START })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: ' start' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '/work/lib' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '/work/docs' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /add-dir/ })).toBeUndefined()
    await ui.unmount()
  }
})

// The kit's engine has no `state` noun to raise the engine's own `state.set`
// with, so /folders, which reads the list again, stands in for it here; the
// hook on `state.set` is checked in a live session.
test('the pane redraws when the engine lists another folder', async ($, on) => {
  const list = { dirs: [{ path: START, source: 'session' }] as Dir[] | undefined }
  engine(on, list)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /folders?$/ }))?.text).toBe('1 folder')
  expect(await ui.find({ type: 'Text', text: /add-dir/ })).toBeDefined()

  list.dirs = [
    { path: START, source: 'session' },
    { path: '/work/lib', source: 'command' },
  ]
  await $.command.run({ ...RUN, command: 'folders', args: 'show' })

  expect((await ui.find({ type: 'Text', text: /folders?$/ }))?.text).toBe('2 folders')
  expect(await ui.find({ type: 'Text', text: '/work/lib' })).toBeDefined()
  await ui.unmount()
})

test('a host without the folder list says so', async ($, on) => {
  engine(on, { dirs: undefined })
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: START })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /doesn't share/ })).toBeDefined()
  await ui.unmount()
})

test('/folders text prints the list, and hide and show toggle the pane', async ($, on) => {
  const opened: string[] = []
  engine(on, { dirs: [{ path: '/work/lib', source: 'cli' }] }, opened)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  expect(opened).toEqual(['session-folders'])

  const listed = await $.command.run({ ...RUN, command: 'folders', args: 'text' })
  expect(listed.text).toBe('Session folders (2):\n  /work/app  (start)\n  /work/lib')

  expect((await $.command.run({ ...RUN, command: 'folders', args: 'hide' })).text).toContain('hidden')
  expect((await $.command.run({ ...RUN, command: 'folders', args: '' })).text).toBe('Session folders pane shown.')
  expect(opened).toEqual(['session-folders', 'session-folders'])
  expect((await $.command.run({ ...RUN, command: 'folders', args: 'nope' })).text).toContain('Unknown option')
})

test('showPane off opens nothing at start', { options: { showPane: false } }, async ($, on) => {
  const opened: string[] = []
  engine(on, { dirs: [] }, opened)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  expect(opened).toEqual([])
})
