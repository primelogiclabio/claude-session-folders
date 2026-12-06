import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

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
// Today may be in season: the plain pane's tests turn the festive labels off.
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
  // The folders `$.fs.list` finds beside the start folder, in /work.
  siblings: string[]
  // A folder's `.git` and when it last changed: the folder is a repo.
  gitAt: Record<string, number>
  // Paths that are files.
  files: string[]
  // What the Add folder dialog was asked, and the answer it gives; none: dismissed.
  asked: { question: string; header: string; options: string[] }[]
  answer?: string
  // /add-dir runs, by their arguments; set, add-dir fails as a mod's call to it.
  added: string[]
  isAddDirRefused?: true
  // Prompt-box fills, and whether the box takes them.
  filled: string[]
  isBoxMissing?: true
  toasts: string[]
  // The commands the engine lists (undefined: the list can't be read) and
  // its MCP servers.
  commands: string[] | undefined
  servers: { name: string; scope: string; state: string }[]
  // The desktop app's request_directory calls, by their arguments, and how it
  // answers: granted, a failed answer's text, or a refusal.
  requested: Record<string, unknown>[]
  app?: { isError: string } | { deny: string }
}

const APP = { name: 'ccd_directory', scope: 'sdk', state: 'connected' }
const NO_ADD = "This host can't add folders from the mod: it has neither /add-dir nor the desktop app's folder access."

function world(dirs: Dir[] | undefined, repos: Record<string, Repo> = {}): World {
  return {
    dirs,
    repos: { [START]: onBranch('main'), ...repos },
    opened: [],
    gitRuns: 0,
    siblings: [],
    gitAt: {},
    files: [],
    asked: [],
    added: [],
    filled: [],
    toasts: [],
    commands: ['add-dir'],
    servers: [],
    requested: [],
  }
}

// The desktop app: no /add-dir, its own folder access connected.
function onDesktop(w: World): World {
  w.commands = []
  w.servers = [APP]

  return w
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
    const path = key(e.path)
    const repo = path.endsWith('/.git') ? w.gitAt[path.slice(0, -'/.git'.length)] : undefined
    if (repo !== undefined) return { value: { kind: 'dir', size: 0, mtimeMs: repo, isLink: false } }
    if (w.files.includes(path)) return { value: { kind: 'file', size: 10, mtimeMs: 0, isLink: false } }
    if (w.repos[path] === undefined) return { deny: `$.fs.stat(${e.path}) failed: ENOENT` }

    return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } }
  })
  on('fs.list', (_, e) => {
    if (key(e.path) !== '/work') return { deny: `$.fs.list(${e.path}) failed: ENOENT` }

    return { value: w.siblings.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const asked = e.questions[0]
    w.asked.push({ question: asked?.question ?? '', header: asked?.header ?? '', options: asked?.options.map(one => one.label) ?? [] })
    if (w.answer === undefined || asked === undefined) return { deny: 'The user dismissed the question.' }

    return { result: { questions: e.questions, answers: { [asked.question]: w.answer } } }
  })
  on('command.run', { command: 'add-dir' }, (_, e) => {
    if (w.isAddDirRefused) throw new Error('add-dir is not available to plugins')
    w.added.push(e.args)

    return { text: `Added ${e.args} as a working directory for this session` }
  })
  on('command.list', () => {
    if (w.commands === undefined) return { deny: 'no command list here' }

    return { value: w.commands.map(name => ({ name, description: '', source: 'builtin' as const })) }
  })
  on('state.get', { plugin: 'engine', key: 'servers' }, () => ({ value: { value: w.servers, version: 1 } }))
  on('mcp.call', (_, e) => {
    if (e.server !== 'ccd_directory' || e.tool !== 'request_directory') return { deny: `no tool ${e.server} ${e.tool}` }
    w.requested.push(e.args)
    const app = w.app
    if (app !== undefined && 'deny' in app) return { deny: app.deny }
    if (app !== undefined) return { value: { content: [{ type: 'text' as const, text: app.isError }], isError: true } }

    return { value: { content: [{ type: 'text' as const, text: `Folder access granted: ${String(e.args.path ?? 'picked')}` }], isError: false } }
  })
  on('prompt.fill', (_, e) => {
    w.filled.push(e.text)

    return { isFilled: w.isBoxMissing !== true }
  })
  on('ui.toast', (_, e) => {
    w.toasts.push(e.text)

    return { value: undefined }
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

    // Theme colours: the header and start mark orange, a branch name in the
    // suggestion colour, the problems warning and error, the rest dim.
    expect((await ui.find({ type: 'Text', text: '5 folders' }))?.props.color).toBe('claude')
    expect((await ui.find({ type: 'Text', text: ' start' }))?.props.color).toBe('claude')
    expect((await ui.find({ type: 'Text', text: '  main' }))?.props.color).toBe('suggestion')
    expect((await ui.find({ type: 'Text', text: '  detached @ 1a2b3c4' }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Text', text: '  missing' }))?.props.color).toBe('error')
    for (const text of ['  no git', '  ?']) {
      const found = await ui.find({ type: 'Text', text })
      expect(found?.props.color).toBeUndefined()
      expect(found?.props.dimColor).toBe(true)
    }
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
  expect(await ui.find({ type: 'Text', text: /Add folder adds one/ })).toBeDefined()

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

test('in season the pane dresses up, and /folders text stays plain', FESTIVE, async ($, on) => {
  const w = world(
    [
      { path: '/work/lib', source: 'cli' },
      { path: '/work/notes', source: 'command' },
      { path: '/work/gone', source: 'localSettings' },
    ],
    { '/work/lib': onBranch('dev'), '/work/notes': NO_GIT },
  )
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const text = (await $.command.run({ ...RUN, command: 'folders', args: 'text' })).text
  expect(text).toBe('Session folders (4):\n  /work/app  main  (start)\n  /work/lib  dev\n  /work/notes  no git\n  /work/gone  missing')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: '4 folders under the tree' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  dev' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  coal' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  lost in the snow' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: ' ★ start' })).toBeDefined()
    expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.label).toBe('Check it twice')

    // Red and green: a green tree, branch names alternating down the list,
    // a gold star; coal stays dim.
    expect((await ui.find({ type: 'Text', text: '4 folders under the tree' }))?.props.color).toBe('success')
    expect((await ui.find({ type: 'Text', text: '  main' }))?.props.color).toBe('success')
    expect((await ui.find({ type: 'Text', text: '  dev' }))?.props.color).toBe('error')
    expect((await ui.find({ type: 'Text', text: ' ★ start' }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Text', text: '  lost in the snow' }))?.props.color).toBe('error')
    expect((await ui.find({ type: 'Text', text: '  coal' }))?.props.dimColor).toBe(true)
    await ui.unmount()
  }
})

test('colour off keeps the pane uncoloured, in season too', { options: { season: 'always', colour: false } }, async ($, on) => {
  const w = world(
    [
      { path: '/work/lib', source: 'cli' },
      { path: '/work/gone', source: 'localSettings' },
    ],
    { '/work/lib': { show: { exitCode: 0, stdout: '\n', stderr: '' }, head: '1a2b3c4' } },
  )
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: '  main' })).toBeDefined()
    for (const found of await ui.findAll({ type: 'Text' })) expect(found.props.color).toBeUndefined()
    // As before colour: the empty states and the start mark dim, the rest plain.
    expect((await ui.find({ type: 'Text', text: '  lost in the snow' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: ' ★ start' }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: '  main' }))?.props.dimColor).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: '  off the sleigh @ 1a2b3c4' }))?.props.dimColor).toBeUndefined()
    await ui.unmount()
  }
})

test('in season the plain notes still show', FESTIVE, async ($, on) => {
  engine(on, world([], { [START]: { show: { reject: GIT_MISSING } } }))
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /git not found/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /No added folders/ })).toBeDefined()
  await ui.unmount()
})

test('season off keeps the pane plain', PLAIN, async ($, on) => {
  engine(on, world([]))
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'folders', args: 'text' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '1 folder' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: / start$/ })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props.label).toBe('Refresh')
  await ui.unmount()
})

// /work holds the start folder and its siblings: repos with their `.git`
// times, one plain folder, a hidden one, and one already in the session.
function siblingWorld(): World {
  const w = world(
    [
      { path: START, source: 'session' },
      { path: '/work/tools', source: 'command' },
    ],
    {
      '/work/lib': onBranch('dev'),
      '/work/docs': onBranch('main'),
      '/work/tools': onBranch('main'),
      '/work/old': onBranch('main'),
      '/work/notes': NO_GIT,
      '/work/.cache': NO_GIT,
    },
  )
  w.siblings = ['app', 'lib', 'docs', 'tools', 'old', 'notes', '.cache']
  w.gitAt = { [START]: 900, '/work/lib': 800, '/work/tools': 700, '/work/docs': 500, '/work/old': 100, '/work/.cache': 999 }
  w.files = ['/work/readme.md']

  return w
}

test('Add folder offers the newest sibling repos and adds the one picked, on every surface', PLAIN, async ($, on) => {
  const w = siblingWorld()
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    w.answer = 'docs'
    await ui.press({ key: 'add' })

    expect(w.asked.at(-1)).toEqual({ question: 'Which folder should this session add?', header: 'Add folder', options: ['lib', 'docs', 'old'] })
    expect(w.added.at(-1)).toBe('/work/docs')
    await ui.unmount()
  }
  expect(w.toasts).toEqual([])
})

test('a path typed under Other is taken from the start folder', PLAIN, async ($, on) => {
  const w = siblingWorld()
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  w.answer = ' "../notes" '
  await ui.press({ key: 'add' })
  expect(w.added).toEqual(['/work/notes'])
  await ui.unmount()
})

test('Add folder adds nothing for a missing folder, a file or a listed one, and says why', PLAIN, async ($, on) => {
  const w = siblingWorld()
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  for (const answer of ['/work/gone', '/work/readme.md', '/work/tools', '.']) {
    w.answer = answer
    await ui.press({ key: 'add' })
  }

  expect(w.added).toEqual([])
  expect(w.toasts).toEqual([
    "/work/gone wasn't found.",
    "/work/readme.md isn't a folder.",
    '/work/tools is already in this session.',
    '/work/app is already in this session.',
  ])
  await ui.unmount()
})

test('a dismissed dialog adds nothing', PLAIN, async ($, on) => {
  const w = siblingWorld()
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'add' })
  expect(w.asked).toHaveLength(1)
  expect(w.added).toEqual([])
  expect(w.toasts).toEqual([])
  await ui.unmount()
})

test('with fewer than two sibling repos the dialog offers none, and its own Yes adds nothing', PLAIN, async ($, on) => {
  const w = world([], { '/work/lib': onBranch('dev') })
  w.siblings = ['app', 'lib']
  w.gitAt = { [START]: 2, '/work/lib': 1 }
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  w.answer = 'Yes'
  await ui.press({ key: 'add' })
  expect(w.asked[0]?.options).not.toContain('lib')
  expect(w.added).toEqual([])
  expect(w.toasts).toEqual(["Add folder: type the folder's path under Other."])
  await ui.unmount()
})

// /folders leaves /add-dir and the dialog running when it answers: the
// clock's settle lets them finish.
test('/folders add <path> adds it, or says why not; bare, it asks', PLAIN, async ($, on) => {
  const w = siblingWorld()
  engine(on, w)
  const clock = mock.clock(on)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  expect((await $.command.run({ ...RUN, command: 'folders', args: 'add ../lib' })).text).toBe('Adding /work/lib with /add-dir.')
  await clock.settle()
  expect(w.added).toEqual(['/work/lib'])
  expect(w.filled).toEqual([])
  expect((await $.command.run({ ...RUN, command: 'folders', args: 'ADD "/work/gone"' })).text).toBe("/work/gone wasn't found.")
  await clock.settle()
  expect(w.added).toEqual(['/work/lib'])

  w.answer = 'old'
  await $.command.run({ ...RUN, command: 'folders', args: 'add' })
  await clock.settle()
  expect(w.asked).toHaveLength(1)
  expect(w.added).toEqual(['/work/lib', '/work/old'])
})

test('where a mod cannot run /add-dir, the command goes in the prompt box', PLAIN, async ($, on) => {
  const w = siblingWorld()
  w.isAddDirRefused = true
  engine(on, w)
  const clock = mock.clock(on)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  await $.command.run({ ...RUN, command: 'folders', args: 'add ../lib' })
  await clock.settle()
  expect(w.filled).toEqual(['/add-dir /work/lib'])
  expect(w.toasts).toEqual([])

  w.isBoxMissing = true
  await $.command.run({ ...RUN, command: 'folders', args: 'add ../docs' })
  await clock.settle()
  expect(w.toasts).toEqual(['Type /add-dir /work/docs to add it.'])
})

test('a terminal adds with /add-dir even where the command list leaves it out', PLAIN, async ($, on) => {
  const w = siblingWorld()
  w.commands = []
  engine(on, w)
  const clock = mock.clock(on)
  await $.session.start({ cwd: START, surface: 'terminal', isInteractive: true })

  expect((await $.command.run({ ...RUN, command: 'folders', args: 'add ../lib' })).text).toBe('Adding /work/lib with /add-dir.')
  await clock.settle()
  expect(w.added).toEqual(['/work/lib'])
  expect(w.requested).toEqual([])
})

test('in the desktop app Add folder asks the app, and Browse… opens its picker', PLAIN, async ($, on) => {
  const w = onDesktop(siblingWorld())
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'desktop', isInteractive: false })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  w.answer = 'docs'
  await ui.press({ key: 'add' })
  expect(w.asked.at(-1)?.options).toEqual(['lib', 'docs', 'old', 'Browse…'])
  expect(w.requested).toEqual([{ path: '/work/docs' }])

  w.answer = 'Browse…'
  await ui.press({ key: 'add' })
  w.answer = ' "../notes" '
  await ui.press({ key: 'add' })
  w.answer = '/work/tools'
  await ui.press({ key: 'add' })

  expect(w.requested).toEqual([{ path: '/work/docs' }, {}, { path: '/work/notes' }])
  expect(w.added).toEqual([])
  expect(w.filled).toEqual([])
  expect(w.toasts).toEqual(['/work/tools is already in this session.'])
  await ui.unmount()
})

test('in the desktop app one sibling repo is offered beside Browse…, and none opens the picker at once', PLAIN, async ($, on) => {
  const w = onDesktop(world([], { '/work/lib': onBranch('dev') }))
  w.siblings = ['app', 'lib']
  w.gitAt = { [START]: 2, '/work/lib': 1 }
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'desktop', isInteractive: false })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  w.answer = 'lib'
  await ui.press({ key: 'add' })
  expect(w.asked.at(-1)?.options).toEqual(['lib', 'Browse…'])
  expect(w.requested).toEqual([{ path: '/work/lib' }])

  w.siblings = ['app']
  await ui.press({ key: 'add' })
  expect(w.asked).toHaveLength(1)
  expect(w.requested).toEqual([{ path: '/work/lib' }, {}])
  await ui.unmount()
})

test("the app's refusal or failed answer shows in a toast", PLAIN, async ($, on) => {
  const w = onDesktop(siblingWorld())
  engine(on, w)
  await $.session.start({ cwd: START, surface: 'desktop', isInteractive: false })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  w.app = { deny: 'PreToolUse:mcp__ccd_directory__request_directory hook error: The requested directory could not be resolved.' }
  w.answer = 'docs'
  await ui.press({ key: 'add' })
  w.app = { isError: 'No folder was selected.' }
  w.answer = 'Browse…'
  await ui.press({ key: 'add' })

  expect(w.toasts).toEqual([
    "Couldn't add /work/docs: The requested directory could not be resolved.",
    "Couldn't add a folder: No folder was selected.",
  ])
  await ui.unmount()
})

test('/folders add in the desktop app goes through the app', PLAIN, async ($, on) => {
  const w = onDesktop(siblingWorld())
  engine(on, w)
  const clock = mock.clock(on)
  await $.session.start({ cwd: START, surface: 'desktop', isInteractive: false })

  expect((await $.command.run({ ...RUN, command: 'folders', args: 'add ../lib' })).text).toBe('Adding /work/lib through the app.')
  await clock.settle()
  expect(w.requested).toEqual([{ path: '/work/lib' }])
  expect(w.added).toEqual([])

  w.answer = 'Browse…'
  expect((await $.command.run({ ...RUN, command: 'folders', args: 'add' })).text).toContain('Browse…')
  await clock.settle()
  expect(w.requested).toEqual([{ path: '/work/lib' }, {}])
})

test('with neither /add-dir nor the app, Add folder hides and /folders add says why', PLAIN, async ($, on) => {
  const w = world([])
  w.commands = []
  engine(on, w)
  const clock = mock.clock(on)
  await $.session.start({ cwd: START, surface: 'desktop', isInteractive: false })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'add' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'refresh' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /No added folders/ }))?.text).toBe('No added folders.')
  await ui.unmount()

  for (const args of ['add ../lib', 'add']) {
    expect((await $.command.run({ ...RUN, command: 'folders', args })).text).toBe(NO_ADD)
  }
  await clock.settle()
  expect(w.asked).toEqual([])
  expect(w.added).toEqual([])
  expect(w.requested).toEqual([])
})
