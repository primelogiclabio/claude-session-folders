import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { rasterCells, sprocketPixels } from '../hooks/sprite'

const PLUGIN = 'session-folders'
const START = '/work/app'

const PANE = {
  plugin: PLUGIN,
  component: 'Pane',
  requestId: 'session-folders',
  props: {
    title: 'Session folders',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } } as const
// Today may be in season: the plain pane's tests turn Sprocket off.
const PLAIN = { options: { season: 'off' } } as const
const FESTIVE = { options: { season: 'always' } } as const
const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

type Dir = { path: string; source: string }
type Answer = { exitCode: number; stdout: string; stderr: string }
// What git answers in a folder: `branch --show-current`, else a failure the
// way $.process.run rejects; `head` for `rev-parse --short HEAD`.
type Repo = { show: Answer | { reject: string }; head?: string }

const onBranch = (name: string): Repo => ({ show: { exitCode: 0, stdout: `${name}\n`, stderr: '' } })
const NO_GIT: Repo = { show: { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' } }
const GIT_MISSING = "session-folders: $.process.run(git) failed to start: ENOENT: Command 'git' not found or is in an unsafe location"
const TIMEOUT = 'session-folders: $.process.run(git) aborted: still running after 5000ms'

type World = {
  dirs: Dir[] | undefined
  // Folders that exist, with what git says there; any other path is missing.
  repos: Record<string, Repo>
  opened: string[]
  gitRuns: number
  // Set, the next git call waits for it, then answers `old`.
  hold?: Promise<void>
}

function world(dirs: Dir[] | undefined, repos: Record<string, Repo> = {}): World {
  return { dirs, repos: { [START]: onBranch('main'), ...repos }, opened: [], gitRuns: 0 }
}

// The engine hands fs and process calls absolute paths, a drive letter on
// Windows: the folders here are named in POSIX form.
const key = (path: string) => path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')

// Nothing sits beneath the plugin: these hooks stand for the engine.
function engine(on: On, w: World) {
  on('command.register', () => ({ value: { command: 'folders' } }))
  on('ui.open', (_, e) => {
    w.opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('ui.close', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('state.get', { plugin: 'engine', key: 'rules' }, () => ({
    value: { value: w.dirs === undefined ? undefined : { rules: [], directories: w.dirs }, version: 1 },
  }))
  // A hook's `{ deny }` is the call's error, as the engine's own rejection is.
  on('fs.stat', (_, e) => {
    if (w.repos[key(e.path)] === undefined) return { deny: `$.fs.stat(${e.path}) failed: ENOENT` }

    return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } }
  })
  on('process.run', async (_, e) => {
    w.gitRuns += 1
    const hold = w.hold
    if (hold !== undefined) {
      w.hold = undefined
      await hold

      return { value: { exitCode: 0, stdout: 'old\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const repo = w.repos[key(e.init?.cwd ?? '')]
    if (repo === undefined) return { deny: '$.process.run(git) failed to start: ENOENT: no such file or directory' }
    if (e.argv[1] === 'rev-parse') return { value: { exitCode: 0, stdout: `${repo.head ?? ''}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    if ('reject' in repo.show) return { deny: repo.show.reject }

    return { value: { ...repo.show, isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

test('the pane lists every folder with its git state, on every surface', PLAIN, async ($, on) => {
  const w = world(
    [
      { path: START, source: 'session' },
      { path: '/work/lib', source: 'cli' },
      { path: '/work/notes', source: 'command' },
      { path: '/work/gone', source: 'localSettings' },
      { path: '/work/slow', source: 'command' },
    ],
    {
      '/work/lib': { show: { exitCode: 0, stdout: '\n', stderr: '' }, head: '1a2b3c4' },
      '/work/notes': NO_GIT,
      '/work/slow': { show: { reject: TIMEOUT } },
    },
  )
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  // /folders waits for the branches, which session.start reads without waiting.
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: /folders?$/ }))?.text).toBe('5 folders')
    expect(await ui.find({ type: 'Text', text: START })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  main' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: ' start' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  detached @ 1a2b3c4' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  no git' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  missing' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  ?' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /git not found/ })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'refresh' })).toBeDefined()
    await ui.unmount()
  }
})

test('/folders text prints the branches; hide and show toggle the pane', async ($, on) => {
  const w = world([{ path: '/work/lib', source: 'cli' }], { '/work/lib': NO_GIT })
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  expect(w.opened).toEqual(['session-folders'])

  const listed = await $.command.run({ ...RUN, command: 'folders', args: 'text' })
  expect(listed.text).toBe('Session folders (2):\n  /work/app  main  (start)\n  /work/lib  no git')

  expect((await $.command.run({ ...RUN, command: 'folders', args: 'hide' })).text).toContain('hidden')
  expect((await $.command.run({ ...RUN, command: 'folders', args: '' })).text).toBe('Session folders pane shown.')
  expect(w.opened).toEqual(['session-folders', 'session-folders'])
  expect((await $.command.run({ ...RUN, command: 'folders', args: 'nope' })).text).toContain('Unknown option')
})

test('git not found shows once, under the list', PLAIN, async ($, on) => {
  const w = world([{ path: '/work/lib', source: 'cli' }], { [START]: { show: { reject: GIT_MISSING } }, '/work/lib': { show: { reject: GIT_MISSING } } })
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const text = (await $.command.run({ ...RUN, command: 'folders', args: 'text' })).text

  expect(text).toBe('Session folders (2):\n  /work/app  (start)\n  /work/lib\ngit not found: branches are not shown.')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /git not found/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '  ?' })).toBeUndefined()
  await ui.unmount()
})

test('the pane redraws when the engine lists another folder', PLAIN, async ($, on) => {
  // The kit's engine has no `state` noun to raise the engine's own
  // `state.set` with, so /folders, which reads the list again, stands in for
  // it here; the hook on `state.set` is checked in a live session.
  const w = world([{ path: START, source: 'session' }], { '/work/lib': onBranch('dev') })
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /folders?$/ }))?.text).toBe('1 folder')
  expect(await ui.find({ type: 'Text', text: /add-dir/ })).toBeDefined()

  w.dirs = [
    { path: START, source: 'session' },
    { path: '/work/lib', source: 'command' },
  ]
  await $.command.run({ ...RUN, command: 'folders', args: 'show' })

  expect((await ui.find({ type: 'Text', text: /folders?$/ }))?.text).toBe('2 folders')
  expect(await ui.find({ type: 'Text', text: '/work/lib' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '  dev' })).toBeDefined()
  await ui.unmount()
})

test('a main-loop turn reads the branches again; a subagent turn does not', PLAIN, async ($, on) => {
  const w = world([])
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '  main' })).toBeDefined()

  w.repos[START] = onBranch('feature')
  const runs = w.gitRuns
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  expect(w.gitRuns).toBe(runs)

  await $.turn.complete(TURN)
  await ui.press({ key: 'refresh' }) // settles the read the turn left running
  expect(await ui.find({ type: 'Text', text: '  feature' })).toBeDefined()
  await ui.unmount()
})

test('Refresh reads the branches again', PLAIN, async ($, on) => {
  const w = world([])
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'desktop', isInteractive: false })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  w.repos[START] = onBranch('hotfix')
  await ui.press({ key: 'refresh' })

  expect(await ui.find({ type: 'Text', text: '  hotfix' })).toBeDefined()
  await ui.unmount()
})

test('a read that a newer one overtook writes nothing', PLAIN, async ($, on) => {
  const w = world([])
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  let release = () => {}
  w.hold = new Promise<void>(resolve => (release = resolve))

  const first = $.command.run({ ...RUN, command: 'folders', args: 'text' })
  w.repos[START] = onBranch('new')
  const second = await $.command.run({ ...RUN, command: 'folders', args: 'text' })
  release()
  await first

  expect(second.text).toContain('/work/app  new  (start)')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '  new' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '  old' })).toBeUndefined()
  await ui.unmount()
})

test('a host without the folder list says so', PLAIN, async ($, on) => {
  engine(on, world(undefined))
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: START })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /doesn't share/ })).toBeDefined()
  await ui.unmount()
})

test('showPane off opens nothing at start', { options: { showPane: false } }, async ($, on) => {
  const w = world([])
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  expect(w.opened).toEqual([])
})

test('in season Sprocket minds the pane, and /folders text stays plain', FESTIVE, async ($, on) => {
  const w = world(
    [
      { path: '/work/lib', source: 'cli' },
      { path: '/work/notes', source: 'command' },
    ],
    { '/work/lib': onBranch('dev'), '/work/notes': NO_GIT },
  )
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const text = (await $.command.run({ ...RUN, command: 'folders', args: 'text' })).text
  expect(text).toBe('Session folders (3):\n  /work/app  main  (start)\n  /work/lib  dev\n  /work/notes  no git')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: 'Coal for 1 folder: no git there.' })).toBeDefined()
    if (surface === 'terminal') {
      const raster = await ui.find({ type: 'Raster', key: 'sprocket' })
      expect([raster?.props.columns, raster?.props.rows]).toEqual([18, 10])
      expect(raster?.props.cells).toBe(rasterCells(sprocketPixels('smug')).cells)
    } else {
      const svg = await ui.find({ type: 'Svg' })
      expect(svg?.props.alt).toBe('Sprocket the reindeer')
      expect(String(svg?.props.source)).toContain('shape-rendering="crispEdges"')
    }
    expect(await ui.find({ type: 'Text', text: '3 folders under the tree' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  coal' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  dev' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: ' ★ start' })).toBeDefined()
    expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.label).toBe('Check it twice')
    await ui.unmount()
  }
})

test('in season his nose finds a lost folder, and his line stands for the notes', FESTIVE, async ($, on) => {
  const w = world([{ path: '/work/gone', source: 'localSettings' }])
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: 'My nose lit up 1 lost folder: not where it was.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '  lost in the snow' })).toBeDefined()
  expect((await ui.find({ type: 'Raster', key: 'sprocket' }))?.props.cells).toBe(rasterCells(sprocketPixels('lost')).cells)
  await ui.unmount()

  w.dirs = []
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })
  const alone = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await alone.find({ type: 'Text', text: /Just one folder/ })).toBeDefined()
  expect(await alone.find({ type: 'Text', text: /No added folders/ })).toBeUndefined()
  await alone.unmount()
})

test('a narrow pane keeps his line and drops the art', FESTIVE, async ($, on) => {
  engine(on, world([]))
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 24 }, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Just one folder/ })).toBeDefined()
  expect(await ui.find({ type: 'Raster' })).toBeUndefined()
  await ui.unmount()
})

test('season off keeps the pane plain', PLAIN, async ($, on) => {
  engine(on, world([]))
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '1 folder' })).toBeDefined()
  expect(await ui.find({ type: 'Raster' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.label).toBe('Refresh')
  await ui.unmount()
})
