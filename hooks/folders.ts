import type { FolderRow } from '../types'

/** An entry of the engine's `rules.directories`. */
export type EngineDirectory = { path: string; source: string }

function isWindows(path: string): boolean {
  return /^[A-Za-z]:/.test(path) || path.startsWith('\\\\')
}

/** The path with one kind of separator and no trailing one, roots kept. */
export function displayPath(path: string): string {
  if (isWindows(path)) {
    const native = path.replace(/\//g, '\\')
    const trimmed = native.replace(/\\+$/, '')

    return /^[A-Za-z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed
  }
  const trimmed = path.replace(/\/+$/, '')

  return trimmed === '' ? '/' : trimmed
}

/** Whether two paths name the same folder; Windows paths ignore case and slash direction. */
export function samePath(a: string, b: string): boolean {
  const key = (path: string) => {
    const shown = displayPath(path)

    return isWindows(shown) ? shown.toLowerCase() : shown
  }

  return key(a) === key(b)
}

/**
 * The pane's rows: the start folder first, then each folder the engine lists
 * in its order, once. The engine lists the start folder too, so it is skipped
 * there. `dirs` is `undefined` where the host doesn't serve the list.
 */
export function mergeFolders(start: string, dirs: readonly EngineDirectory[] | undefined): FolderRow[] {
  const rows: FolderRow[] = [{ path: displayPath(start), isStart: true, branch: { kind: 'unknown' } }]
  for (const dir of dirs ?? []) {
    if (rows.some(row => samePath(row.path, dir.path))) continue
    rows.push({ path: displayPath(dir.path), isStart: false, branch: { kind: 'unknown' } })
  }

  return rows
}

/** The last segment of a path: the folder's own name. */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)

  return parts[parts.length - 1] ?? path
}

/**
 * Fits a path into `max` cells by cutting its middle, so the folder's name
 * at the end stays whole wherever it fits.
 */
export function clipMiddle(path: string, max: number): string {
  if (path.length <= max) return path
  if (max <= 1) return '…'.slice(0, Math.max(0, max))
  const room = max - 1
  const name = folderName(path)
  // The end gets about two thirds, and all of the folder's name when it fits.
  const end = Math.min(room, Math.max(Math.ceil(room * 0.65), name.length + 1))
  const start = room - end

  return `${path.slice(0, start)}…${path.slice(path.length - end)}`
}

/** The list as text, for /folders text and hosts that draw no pane. */
export function formatList(rows: readonly FolderRow[], isListHidden: boolean): string {
  const lines = [`Session folders (${rows.length}):`]
  for (const row of rows) lines.push(`  ${row.path}${row.isStart ? '  (start)' : ''}`)
  if (isListHidden) lines.push("This host doesn't share the session's added folders.")
  else if (rows.length === 1) lines.push('No added folders: /add-dir <path> adds one.')

  return lines.join('\n')
}
