import { describe, expect, test } from 'claude-code/testing'

import type { BranchState, FolderRow } from '../types'
import { festiveHeader, festiveLabel, isChristmas, isFestive, seasonSetting, sprocket } from '../hooks/season'

const day = (month: number, date: number) => new Date(2026, month - 1, date, 12)

const row = (path: string, branch: BranchState, isStart = false): FolderRow => ({ path, isStart, branch })
const START = row('/work/app', { kind: 'branch', name: 'main' }, true)
const PLAIN = { isGitMissing: false, isListHidden: false }

describe('the season', () => {
  test('runs from 1 December to 6 January', () => {
    expect(isChristmas(day(11, 30))).toBe(false)
    expect(isChristmas(day(12, 1))).toBe(true)
    expect(isChristmas(day(12, 25))).toBe(true)
    expect(isChristmas(day(1, 6))).toBe(true)
    expect(isChristmas(day(1, 7))).toBe(false)
    expect(isChristmas(day(7, 4))).toBe(false)
  })

  test('the option turns it off, or on all year', () => {
    expect(isFestive('auto', day(12, 5))).toBe(true)
    expect(isFestive('auto', day(7, 4))).toBe(false)
    expect(isFestive('off', day(12, 25))).toBe(false)
    expect(isFestive('always', day(7, 4))).toBe(true)
  })

  test('an unknown option value is auto', () => {
    expect(seasonSetting('always')).toBe('always')
    expect(seasonSetting('off')).toBe('off')
    expect(seasonSetting('summer')).toBe('auto')
    expect(seasonSetting(undefined)).toBe('auto')
  })
})

describe('festive labels', () => {
  test('each state has one; a branch keeps its name', () => {
    expect(festiveLabel({ kind: 'branch', name: 'feat/x' })).toBe('feat/x')
    expect(festiveLabel({ kind: 'detached', sha: '1a2b3c4' })).toBe('off the sleigh @ 1a2b3c4')
    expect(festiveLabel({ kind: 'detached', sha: '' })).toBe('off the sleigh')
    expect(festiveLabel({ kind: 'none' })).toBe('coal')
    expect(festiveLabel({ kind: 'missing' })).toBe('lost in the snow')
    expect(festiveLabel({ kind: 'reading' })).toBe('checking it twice…')
    expect(festiveLabel({ kind: 'unknown' })).toBe('snowed in')
    expect(festiveLabel({ kind: 'unknown' }, true)).toBe('')
  })

  test('the header counts what is under the tree', () => {
    expect(festiveHeader(1)).toBe('1 folder under the tree')
    expect(festiveHeader(3)).toBe('3 folders under the tree')
  })
})

describe('Sprocket', () => {
  const lib = (branch: BranchState) => row('/work/lib', branch)

  test('every folder on a branch: a nice list', () => {
    expect(sprocket([START, lib({ kind: 'branch', name: 'dev' })], PLAIN)).toEqual({
      face: 'happy',
      line: "Every folder's on a branch. Nice list!",
    })
  })

  test('one line for each state, counted', () => {
    expect(sprocket([START, lib({ kind: 'none' })], PLAIN).line).toBe('Coal for 1 folder: no git there.')
    expect(sprocket([START, lib({ kind: 'none' }), row('/w/b', { kind: 'none' })], PLAIN).line).toBe('Coal for 2 folders: no git there.')
    expect(sprocket([START, lib({ kind: 'missing' })], PLAIN).line).toBe('My nose lit up 1 lost folder: not where it was.')
    expect(sprocket([START, lib({ kind: 'missing' }), row('/w/b', { kind: 'missing' })], PLAIN).line).toBe(
      'My nose lit up 2 lost folders: not where they were.',
    )
    expect(sprocket([START, lib({ kind: 'unknown' })], PLAIN).line).toBe("1 folder is snowed in: git didn't answer. Check it twice?")
    expect(sprocket([START, lib({ kind: 'reading' })], PLAIN)).toEqual({ face: 'sleepy', line: 'Checking it twice…' })
    expect(sprocket([START, lib({ kind: 'detached', sha: 'abc' })], PLAIN).line).toBe('1 folder is off the sleigh: a detached HEAD.')
    expect(sprocket([START], PLAIN).line).toBe('Just one folder? /add-dir puts more under the tree.')
    expect(sprocket([START], { isGitMissing: false, isListHidden: true }).line).toBe('This host keeps its other folders to itself.')
  })

  test('the worst news comes first', () => {
    const all = [START, lib({ kind: 'none' }), row('/w/b', { kind: 'missing' }), row('/w/c', { kind: 'unknown' })]

    expect(sprocket(all, { isGitMissing: true, isListHidden: false })).toEqual({
      face: 'cross',
      line: "No git in the stable! I can't read the branches.",
    })
    expect(sprocket(all, PLAIN).face).toBe('lost')
    expect(sprocket(all.filter(one => one.branch.kind !== 'missing'), PLAIN).face).toBe('snowed')
    expect(sprocket([START, lib({ kind: 'none' }), row('/w/b', { kind: 'reading' })], PLAIN).face).toBe('smug')
  })
})
