import { describe, expect, test } from 'claude-code/testing'

import {
  addProblem,
  appProblem,
  branchFromShowCurrent,
  branchLabel,
  cleanTypedPath,
  clipMiddle,
  displayPath,
  formatList,
  isCommandMissing,
  joinPath,
  mergeFolders,
  parentOf,
  pickRoute,
  pickSuggestions,
  resolveTyped,
  samePath,
} from '../hooks/folders'

const START = 'F:\\dev\\app'

describe('mergeFolders', () => {
  test('the start folder alone when nothing is added', () => {
    expect(mergeFolders(START, [])).toEqual([{ path: START, isStart: true, branch: { kind: 'reading' } }])
  })

  test('a host without the list gives the start folder alone', () => {
    expect(mergeFolders(START, undefined).map(row => row.path)).toEqual([START])
  })

  test('added folders follow the start folder, in the engine order', () => {
    const rows = mergeFolders(START, [
      { path: 'F:\\dev\\lib', source: 'cli' },
      { path: 'F:\\dev\\docs', source: 'command' },
    ])

    expect(rows.map(row => [row.path, row.isStart])).toEqual([
      [START, true],
      ['F:\\dev\\lib', false],
      ['F:\\dev\\docs', false],
    ])
  })

  test('the engine listing the start folder, in its own spelling, shows it once', () => {
    const rows = mergeFolders(START, [
      { path: 'F:/dev/app', source: 'session' },
      { path: 'F:\\dev\\lib', source: 'cli' },
    ])

    expect(rows.map(row => row.path)).toEqual([START, 'F:\\dev\\lib'])
  })

  test('a folder listed twice shows once', () => {
    const rows = mergeFolders(START, [
      { path: 'F:\\dev\\lib', source: 'cli' },
      { path: 'f:/Dev/Lib/', source: 'localSettings' },
    ])

    expect(rows.map(row => row.path)).toEqual([START, 'F:\\dev\\lib'])
  })

  test('a known folder keeps its branch, a new one is reading', () => {
    const before = [
      { path: START, isStart: true, branch: { kind: 'branch', name: 'main' } },
      { path: 'F:\\dev\\lib', isStart: false, branch: { kind: 'none' } },
    ] as const
    const rows = mergeFolders(START, [{ path: 'f:/dev/lib', source: 'cli' }, { path: 'F:\\dev\\new', source: 'command' }], before)

    expect(rows.map(row => row.branch)).toEqual([{ kind: 'branch', name: 'main' }, { kind: 'none' }, { kind: 'reading' }])
  })

  test('POSIX paths keep their case', () => {
    const rows = mergeFolders('/work/app', [
      { path: '/work/App', source: 'cli' },
      { path: '/work/app/', source: 'session' },
    ])

    expect(rows.map(row => row.path)).toEqual(['/work/app', '/work/App'])
  })
})

describe('paths', () => {
  test('displayPath uses one separator and keeps roots', () => {
    expect(displayPath('F:/dev/app/')).toBe('F:\\dev\\app')
    expect(displayPath('F:/')).toBe('F:\\')
    expect(displayPath('/work/app/')).toBe('/work/app')
    expect(displayPath('/')).toBe('/')
  })

  test('samePath ignores case and slashes on Windows only', () => {
    expect(samePath('F:\\Dev\\App', 'f:/dev/app/')).toBe(true)
    expect(samePath('/work/App', '/work/app')).toBe(false)
  })
})

describe('clipMiddle', () => {
  test('a path that fits is unchanged', () => {
    expect(clipMiddle('F:\\dev\\app', 20)).toBe('F:\\dev\\app')
  })

  test('a long path keeps its start and the folder name', () => {
    const path = 'F:\\development\\claude-tools-repo\\claude-session-folders'
    const clipped = clipMiddle(path, 40)

    expect(clipped.length).toBe(40)
    expect(clipped.startsWith('F:\\')).toBe(true)
    expect(clipped.endsWith('\\claude-session-folders')).toBe(true)
    expect(clipped).toContain('…')
  })

  test('a name longer than the room keeps its end', () => {
    expect(clipMiddle('/a/averyveryverylongfoldername', 10)).toBe('…oldername')
  })

  test('no room leaves the ellipsis', () => {
    expect(clipMiddle('/work/app', 1)).toBe('…')
  })
})

describe('branches', () => {
  test('git branch --show-current, read', () => {
    expect(branchFromShowCurrent({ exitCode: 0, stdout: 'main\n', stderr: '' })).toEqual({ kind: 'branch', name: 'main' })
    expect(branchFromShowCurrent({ exitCode: 0, stdout: '\n', stderr: '' })).toEqual({ kind: 'detached', sha: '' })
    expect(
      branchFromShowCurrent({ exitCode: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' }),
    ).toEqual({ kind: 'none' })
    expect(branchFromShowCurrent({ exitCode: 128, stdout: '', stderr: 'fatal: detected dubious ownership' })).toEqual({ kind: 'unknown' })
  })

  test('a missing git is told from a timeout and a missing folder', () => {
    expect(isCommandMissing("x: $.process.run(git) failed to start: ENOENT: Command 'git' not found or is in an unsafe location")).toBe(true)
    expect(isCommandMissing('x: $.process.run(git) aborted: still running after 5000ms')).toBe(false)
    expect(isCommandMissing("x: $.process.run(git) failed to start: ENOENT: no such file or directory, uv_spawn 'git.exe'")).toBe(false)
  })

  test('each state has its label', () => {
    expect(branchLabel({ kind: 'branch', name: 'feat/x' })).toBe('feat/x')
    expect(branchLabel({ kind: 'detached', sha: '1a2b3c4' })).toBe('detached @ 1a2b3c4')
    expect(branchLabel({ kind: 'none' })).toBe('no git')
    expect(branchLabel({ kind: 'missing' })).toBe('missing')
    expect(branchLabel({ kind: 'reading' })).toBe('…')
    expect(branchLabel({ kind: 'unknown' })).toBe('?')
    expect(branchLabel({ kind: 'unknown' }, true)).toBe('')
  })
})

describe('formatList', () => {
  test('lists the rows with branches and marks the start folder', () => {
    const rows = mergeFolders('/work/app', [{ path: '/work/lib', source: 'cli' }], [
      { path: '/work/app', isStart: true, branch: { kind: 'branch', name: 'main' } },
      { path: '/work/lib', isStart: false, branch: { kind: 'none' } },
    ])

    expect(formatList(rows, false)).toBe('Session folders (2):\n  /work/app  main  (start)\n  /work/lib  no git')
  })

  test('says once that git is missing, with no branch per row', () => {
    const rows = mergeFolders('/work/app', [], [{ path: '/work/app', isStart: true, branch: { kind: 'unknown' } }])

    expect(formatList(rows, false, true)).toBe(
      'Session folders (1):\n  /work/app  (start)\ngit not found: branches are not shown.\nNo added folders: /folders add <path> adds one.',
    )
  })

  test('says how to add one when nothing is added', () => {
    expect(formatList(mergeFolders('/work/app', []), false)).toContain('/folders add <path>')
  })

  test('says so when the host hides the list', () => {
    expect(formatList(mergeFolders('/work/app', undefined), true)).toContain("doesn't share")
  })
})

describe('adding a folder', () => {
  test('parentOf steps up one folder and stops at a root', () => {
    expect(parentOf('/work/app')).toBe('/work')
    expect(parentOf('/work')).toBe('/')
    expect(parentOf('/')).toBeUndefined()
    expect(parentOf('F:\\dev\\app')).toBe('F:\\dev')
    expect(parentOf('F:/dev/app/')).toBe('F:\\dev')
    expect(parentOf('F:\\dev')).toBe('F:\\')
    expect(parentOf('F:\\')).toBeUndefined()
    expect(parentOf('\\\\server\\share\\dev')).toBe('\\\\server\\share')
    expect(parentOf('\\\\server\\share')).toBeUndefined()
  })

  test("joinPath keeps the folder's own separator", () => {
    expect(joinPath('/work', 'lib')).toBe('/work/lib')
    expect(joinPath('/', 'work')).toBe('/work')
    expect(joinPath('F:\\dev', 'lib')).toBe('F:\\dev\\lib')
    expect(joinPath('F:\\', 'dev')).toBe('F:\\dev')
  })

  test('cleanTypedPath drops spaces and one pair of quotes', () => {
    expect(cleanTypedPath('  /work/lib  ')).toBe('/work/lib')
    expect(cleanTypedPath('"F:\\My Work\\lib"')).toBe('F:\\My Work\\lib')
    expect(cleanTypedPath("'/work/a b'")).toBe('/work/a b')
    expect(cleanTypedPath(`"/work/lib'`)).toBe(`"/work/lib'`)
  })

  test('resolveTyped takes a relative path from the start folder', () => {
    expect(resolveTyped('../lib', '/work/app')).toBe('/work/lib')
    expect(resolveTyped('docs', '/work/app')).toBe('/work/app/docs')
    expect(resolveTyped('..\\..\\notes', 'F:\\dev\\tools\\app')).toBe('F:\\dev\\notes')
    expect(resolveTyped('./x/../y', '/work/app')).toBe('/work/app/y')
  })

  test('resolveTyped keeps absolute and ~ paths, and gives nothing for nothing', () => {
    expect(resolveTyped('/srv/lib/', '/work/app')).toBe('/srv/lib')
    expect(resolveTyped('E:/data', 'F:\\dev')).toBe('E:\\data')
    expect(resolveTyped('~/notes', '/work/app')).toBe('~/notes')
    expect(resolveTyped('  ""  ', '/work/app')).toBeUndefined()
  })

  test('pickSuggestions offers the newest folders not in the list, at most three', () => {
    const rows = [{ path: 'F:\\dev\\app' }, { path: 'f:/dev/LIB' }]
    const candidates = [
      { path: 'F:\\dev\\app', mtimeMs: 900 },
      { path: 'F:\\dev\\lib', mtimeMs: 800 },
      { path: 'F:\\dev\\old', mtimeMs: 100 },
      { path: 'F:\\dev\\new', mtimeMs: 500 },
      { path: 'F:\\dev\\mid', mtimeMs: 300 },
      { path: 'F:\\dev\\also', mtimeMs: 300 },
    ]

    expect(pickSuggestions(candidates, rows).map(one => one.path)).toEqual(['F:\\dev\\new', 'F:\\dev\\also', 'F:\\dev\\mid'])
  })

  test('pickSuggestions offers none when fewer than two are left', () => {
    const rows = [{ path: '/work/app' }]

    expect(pickSuggestions([{ path: '/work/app', mtimeMs: 2 }, { path: '/work/lib', mtimeMs: 1 }], rows)).toEqual([])
    expect(pickSuggestions([], rows)).toEqual([])
  })

  test('pickSuggestions offers one where the dialog has another option of its own', () => {
    const rows = [{ path: '/work/app' }]

    expect(pickSuggestions([{ path: '/work/lib', mtimeMs: 1 }], rows, 3, 1)).toEqual([{ path: '/work/lib', mtimeMs: 1 }])
    expect(pickSuggestions([], rows, 3, 1)).toEqual([])
  })

  test('pickRoute: /add-dir where listed, else the app, else /add-dir in a terminal, else none', () => {
    const addDir = [{ name: 'add-dir' }]
    const app = [{ name: 'ccd_directory', state: 'connected' }]

    expect(pickRoute(addDir, app, false)).toBe('add-dir')
    expect(pickRoute([], app, false)).toBe('app')
    // A fresh session may start before the app's server is up.
    expect(pickRoute([], [{ name: 'ccd_directory', state: 'pending' }], false)).toBe('app')
    expect(pickRoute([], [{ name: 'ccd_directory', state: 'failed' }], false)).toBe('none')
    expect(pickRoute([], undefined, true)).toBe('add-dir')
    expect(pickRoute(undefined, [], false)).toBe('add-dir')
    expect(pickRoute([], [], false)).toBe('none')
  })

  test("appProblem gives the app's reason without the engine's prefix", () => {
    const refused = 'session-folders: $.mcp.call(ccd_directory, request_directory) refused: PreToolUse:mcp__ccd_directory__request_directory hook error: The requested directory could not be resolved.'

    expect(appProblem('F:\\dev\\gone', refused)).toBe("Couldn't add F:\\dev\\gone: The requested directory could not be resolved.")
    expect(appProblem(undefined, 'No folder was selected.')).toBe("Couldn't add a folder: No folder was selected.")
    expect(appProblem('/work/lib', ' ')).toBe("Couldn't add /work/lib: the app refused.")
  })

  test("addProblem says why a folder can't be added", () => {
    const rows = [{ path: 'F:\\dev\\app' }]

    expect(addProblem('f:/dev/app', 'dir', rows)).toBe('f:/dev/app is already in this session.')
    expect(addProblem('F:\\dev\\gone', undefined, rows)).toBe("F:\\dev\\gone wasn't found.")
    expect(addProblem('F:\\dev\\a.txt', 'file', rows)).toBe("F:\\dev\\a.txt isn't a folder.")
    expect(addProblem('F:\\dev\\lib', 'dir', rows)).toBeUndefined()
  })
})
