import { describe, expect, test } from 'claude-code/testing'

import { festiveHeader, festiveLabel, isChristmas, isFestive, seasonSetting } from '../hooks/season'

const day = (month: number, date: number) => new Date(2026, month - 1, date, 12)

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
