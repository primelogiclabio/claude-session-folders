import { describe, expect, test } from 'claude-code/testing'

import { clipMiddle, displayPath, formatList, mergeFolders, samePath } from '../hooks/folders'

const START = 'F:\\dev\\app'

describe('mergeFolders', () => {
  test('the start folder alone when nothing is added', () => {
    expect(mergeFolders(START, [])).toEqual([{ path: START, isStart: true, branch: { kind: 'unknown' } }])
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

describe('formatList', () => {
  test('lists the rows and marks the start folder', () => {
    const text = formatList(mergeFolders('/work/app', [{ path: '/work/lib', source: 'cli' }]), false)

    expect(text).toBe('Session folders (2):\n  /work/app  (start)\n  /work/lib')
  })

  test('says how to add one when nothing is added', () => {
    expect(formatList(mergeFolders('/work/app', []), false)).toContain('/add-dir <path>')
  })

  test('says so when the host hides the list', () => {
    expect(formatList(mergeFolders('/work/app', undefined), true)).toContain("doesn't share")
  })
})
