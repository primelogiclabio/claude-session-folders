import { describe, expect, test } from 'claude-code/testing'

import type { BranchState } from '../types'
import { colourSetting, headerPaint, labelPaint, startPaint } from '../hooks/colour'

const ON_BRANCH: BranchState = { kind: 'branch', name: 'main' }
const STATES: BranchState[] = [
  ON_BRANCH,
  { kind: 'detached', sha: '1a2b3c4' },
  { kind: 'none' },
  { kind: 'missing' },
  { kind: 'unknown' },
  { kind: 'reading' },
]

describe('the colour option', () => {
  test('anything but false is on', () => {
    expect(colourSetting(true)).toBe(true)
    expect(colourSetting(undefined)).toBe(true)
    expect(colourSetting('off')).toBe(true)
    expect(colourSetting(false)).toBe(false)
  })
})

describe('branch labels', () => {
  test('every day: branch names stand out, problems warn, empty states are dim', () => {
    expect(labelPaint(ON_BRANCH, 0, false, true)).toEqual({ color: 'suggestion' })
    expect(labelPaint(ON_BRANCH, 1, false, true)).toEqual({ color: 'suggestion' })
    expect(labelPaint({ kind: 'detached', sha: '' }, 0, false, true)).toEqual({ color: 'warning' })
    expect(labelPaint({ kind: 'missing' }, 0, false, true)).toEqual({ color: 'error' })
    expect(labelPaint({ kind: 'none' }, 0, false, true)).toEqual({ dimColor: true })
    expect(labelPaint({ kind: 'unknown' }, 0, false, true)).toEqual({ dimColor: true })
    expect(labelPaint({ kind: 'reading' }, 0, false, true)).toEqual({ dimColor: true })
  })

  test('in season branch names alternate green and red by place in the list', () => {
    expect(labelPaint(ON_BRANCH, 0, true, true)).toEqual({ color: 'success' })
    expect(labelPaint(ON_BRANCH, 1, true, true)).toEqual({ color: 'error' })
    expect(labelPaint(ON_BRANCH, 2, true, true)).toEqual({ color: 'success' })
    expect(labelPaint({ kind: 'detached', sha: '' }, 1, true, true)).toEqual({ color: 'warning' })
    expect(labelPaint({ kind: 'missing' }, 0, true, true)).toEqual({ color: 'error' })
    expect(labelPaint({ kind: 'none' }, 1, true, true)).toEqual({ dimColor: true })
  })

  test('colour off: no colour, and only the empty states and missing are dim', () => {
    for (const isFestive of [false, true]) {
      expect(labelPaint(ON_BRANCH, 1, isFestive, false)).toEqual({})
      expect(labelPaint({ kind: 'detached', sha: '' }, 0, isFestive, false)).toEqual({})
      expect(labelPaint({ kind: 'missing' }, 0, isFestive, false)).toEqual({ dimColor: true })
      expect(labelPaint({ kind: 'none' }, 0, isFestive, false)).toEqual({ dimColor: true })
    }
  })

  test('no run is both coloured and dim', () => {
    for (const branch of STATES) {
      for (const row of [0, 1]) {
        for (const isFestive of [false, true]) {
          for (const isColour of [false, true]) {
            const paint = labelPaint(branch, row, isFestive, isColour)
            expect(paint.color !== undefined && paint.dimColor === true).toBe(false)
          }
        }
      }
    }
  })
})

describe('the header and the start mark', () => {
  test("Claude's orange every day; a green tree and a gold star in season", () => {
    expect(headerPaint(false, true)).toEqual({ color: 'claude' })
    expect(headerPaint(true, true)).toEqual({ color: 'success' })
    expect(startPaint(false, true)).toEqual({ color: 'claude' })
    expect(startPaint(true, true)).toEqual({ color: 'warning' })
  })

  test('colour off: a plain header and a dim mark, as before', () => {
    expect(headerPaint(false, false)).toEqual({})
    expect(headerPaint(true, false)).toEqual({})
    expect(startPaint(false, false)).toEqual({ dimColor: true })
    expect(startPaint(true, false)).toEqual({ dimColor: true })
  })
})
