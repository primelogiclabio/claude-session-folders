import type { BranchState } from '../types'
import { branchLabel } from './folders'

/** The `season` option: Christmas in its season, never, or all year. */
export type SeasonSetting = 'auto' | 'off' | 'always'

/** The option as stored; anything else is the default, `auto`. */
export function seasonSetting(value: unknown): SeasonSetting {
  return value === 'off' || value === 'always' ? value : 'auto'
}

/** 1 December to 6 January, Twelfth Night, in local time. */
export function isChristmas(date: Date): boolean {
  const month = date.getMonth()

  return month === 11 || (month === 0 && date.getDate() <= 6)
}

/** Whether the pane dresses up for Christmas on this date. */
export function isFestive(setting: SeasonSetting, date: Date): boolean {
  if (setting === 'off') return false
  if (setting === 'always') return true

  return isChristmas(date)
}

/** The branch as the pane shows it in season; a branch's name stays as it is. */
export function festiveLabel(branch: BranchState, isGitMissing = false): string {
  switch (branch.kind) {
    case 'detached':
      return branch.sha === '' ? 'off the sleigh' : `off the sleigh @ ${branch.sha}`
    case 'none':
      return 'coal'
    case 'missing':
      return 'lost in the snow'
    case 'reading':
      return 'checking it twice…'
    case 'unknown':
      return isGitMissing ? '' : 'snowed in'
    default:
      return branchLabel(branch, isGitMissing)
  }
}

/** The start folder's mark in season: the star on top of the tree. */
export const FESTIVE_START = ' ★ start'

export const FESTIVE_REFRESH = 'Check it twice'

export function festiveHeader(count: number): string {
  return `${count} ${count === 1 ? 'folder' : 'folders'} under the tree`
}
