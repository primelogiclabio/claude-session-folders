import type { BranchState, FolderRow } from '../types'
import { branchLabel } from './folders'
import type { Face } from './sprite'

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

/** Sprocket's face and what he says about the folders. */
export type Mood = { face: Face; line: string }

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

/**
 * What Sprocket makes of the folders: the first case that applies, from git
 * not found down to every folder on a branch.
 */
export function sprocket(rows: readonly FolderRow[], state: { isGitMissing: boolean; isListHidden: boolean }): Mood {
  const count = (kind: BranchState['kind']) => rows.filter(row => row.branch.kind === kind).length
  if (state.isGitMissing) return { face: 'cross', line: "No git in the stable! I can't read the branches." }

  const missing = count('missing')
  if (missing > 0) {
    return {
      face: 'lost',
      line: `My nose lit up ${missing} lost ${plural(missing, 'folder: not where it was', 'folders: not where they were')}.`,
    }
  }
  const unknown = count('unknown')
  if (unknown > 0) {
    return {
      face: 'snowed',
      line: `${unknown} ${plural(unknown, 'folder is', 'folders are')} snowed in: git didn't answer. Check it twice?`,
    }
  }
  const none = count('none')
  if (none > 0) return { face: 'smug', line: `Coal for ${none} ${plural(none, 'folder', 'folders')}: no git there.` }
  if (count('reading') > 0) return { face: 'sleepy', line: 'Checking it twice…' }

  const detached = count('detached')
  if (detached > 0) {
    return {
      face: 'curious',
      line: `${detached} ${plural(detached, 'folder is', 'folders are')} off the sleigh: a detached HEAD.`,
    }
  }
  if (state.isListHidden) return { face: 'curious', line: 'This host keeps its other folders to itself.' }
  if (rows.length <= 1) return { face: 'happy', line: 'Just one folder? /add-dir puts more under the tree.' }

  return { face: 'happy', line: "Every folder's on a branch. Nice list!" }
}

/** Sprocket's column in the terminal: his 18 cells and a gap before his line. */
export const ART_WIDTH = 20

/** Under this many columns the pane shows his line without him. */
export const ART_MIN_WIDTH = 36

/** CSS pixels to a sprite pixel where he is drawn as an SVG. */
export const SVG_SCALE = 4
