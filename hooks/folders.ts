import type { BranchState, FolderRow } from '../types'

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
 * there. `dirs` is `undefined` where the host doesn't serve the list. A folder
 * `previous` already holds keeps its branch; a new one is `reading`.
 */
export function mergeFolders(
  start: string,
  dirs: readonly EngineDirectory[] | undefined,
  previous: readonly FolderRow[] = [],
): FolderRow[] {
  const branchOf = (path: string): BranchState =>
    previous.find(row => samePath(row.path, path))?.branch ?? { kind: 'reading' }
  const rows: FolderRow[] = [{ path: displayPath(start), isStart: true, branch: branchOf(start) }]
  for (const dir of dirs ?? []) {
    if (rows.some(row => samePath(row.path, dir.path))) continue
    rows.push({ path: displayPath(dir.path), isStart: false, branch: branchOf(dir.path) })
  }

  return rows
}

/** What `git branch --show-current` answered, as `$.process.run` resolves it. */
export type GitAnswer = { exitCode: number; stdout: string; stderr: string }

/**
 * Reads `git branch --show-current`: the branch's name, `detached` when it
 * printed nothing (the caller asks for the commit), `none` outside a repo,
 * and `unknown` for any other answer, such as git refusing the folder.
 */
export function branchFromShowCurrent(answer: GitAnswer): BranchState {
  if (answer.exitCode === 0) {
    const name = answer.stdout.trim()

    return name === '' ? { kind: 'detached', sha: '' } : { kind: 'branch', name }
  }
  if (/not a git repository/i.test(answer.stderr)) return { kind: 'none' }

  return { kind: 'unknown' }
}

/** Whether `$.process.run` rejected because the command itself wasn't found. */
export function isCommandMissing(message: string): boolean {
  return /failed to start/i.test(message) && /not found/i.test(message)
}

/** The branch as the pane and /folders text show it; empty while git is missing. */
export function branchLabel(branch: BranchState, isGitMissing = false): string {
  switch (branch.kind) {
    case 'branch':
      return branch.name
    case 'detached':
      return branch.sha === '' ? 'detached' : `detached @ ${branch.sha}`
    case 'none':
      return 'no git'
    case 'missing':
      return 'missing'
    case 'reading':
      return '…'
    case 'unknown':
      return isGitMissing ? '' : '?'
  }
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
export function formatList(rows: readonly FolderRow[], isListHidden: boolean, isGitMissing = false): string {
  const lines = [`Session folders (${rows.length}):`]
  for (const row of rows) {
    const branch = branchLabel(row.branch, isGitMissing)
    lines.push(`  ${row.path}${branch === '' ? '' : `  ${branch}`}${row.isStart ? '  (start)' : ''}`)
  }
  if (isGitMissing) lines.push('git not found: branches are not shown.')
  if (isListHidden) lines.push("This host doesn't share the session's added folders.")
  else if (rows.length === 1) lines.push('No added folders: /add-dir <path> adds one.')

  return lines.join('\n')
}
