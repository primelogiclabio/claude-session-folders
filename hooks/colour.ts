import type { Color } from 'claude-code'

import type { BranchState } from '../types'

/**
 * How a run of the pane is painted: a theme key, so it follows the person's
 * theme, or dim. Never both: the terminal draws a dim run in the theme's dim
 * color, which would hide the key.
 */
export type Paint = { color?: Color; dimColor?: true }

const DIM: Paint = { dimColor: true }
const PLAIN: Paint = {}

/** The `colour` option as stored: anything but `false` is on. */
export function colourSetting(value: unknown): boolean {
  return value !== false
}

/**
 * A row's branch label. In season branch names alternate green and red by
 * the row's place in the list, so a row keeps its colour when another row's
 * state changes. Off, only the states with nothing to read are dim.
 */
export function labelPaint(branch: BranchState, row: number, isFestive: boolean, isColour: boolean): Paint {
  switch (branch.kind) {
    case 'branch':
      if (!isColour) return PLAIN
      if (isFestive) return { color: row % 2 === 0 ? 'success' : 'error' }

      return { color: 'suggestion' }
    case 'detached':
      return isColour ? { color: 'warning' } : PLAIN
    case 'missing':
      return isColour ? { color: 'error' } : DIM
    case 'none':
    case 'unknown':
    case 'reading':
      return DIM
  }
}

/** The header: the folder count, green under the tree in season. */
export function headerPaint(isFestive: boolean, isColour: boolean): Paint {
  if (!isColour) return PLAIN

  return { color: isFestive ? 'success' : 'claude' }
}

/** The start folder's mark: gold for the star on top in season. */
export function startPaint(isFestive: boolean, isColour: boolean): Paint {
  if (!isColour) return DIM

  return { color: isFestive ? 'warning' : 'claude' }
}
