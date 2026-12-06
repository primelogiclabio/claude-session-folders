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

/** The folder above `path`, or `undefined` at a drive, share or file-system root. */
export function parentOf(path: string): string | undefined {
  const shown = displayPath(path)
  if (isWindows(shown)) {
    const root = /^[A-Za-z]:\\|^\\\\[^\\]+\\[^\\]+/.exec(shown)?.[0] ?? shown
    if (shown.length <= root.length || shown === `${root}\\`) return undefined
    const cut = shown.lastIndexOf('\\')

    return cut < root.length ? root : displayPath(shown.slice(0, cut))
  }
  if (shown === '/') return undefined
  const cut = shown.lastIndexOf('/')

  return cut <= 0 ? '/' : shown.slice(0, cut)
}

/** `name` inside `dir`, with the dir's own kind of separator. */
export function joinPath(dir: string, name: string): string {
  const shown = displayPath(dir)
  const sep = isWindows(shown) ? '\\' : '/'

  return shown.endsWith(sep) ? `${shown}${name}` : `${shown}${sep}${name}`
}

/** A typed path without the spaces around it or one pair of surrounding quotes. */
export function cleanTypedPath(text: string): string {
  const trimmed = text.trim()
  const quoted = /^(["'])(.*)\1$/.exec(trimmed)

  return (quoted?.[2] ?? trimmed).trim()
}

function isAbsolute(path: string): boolean {
  return path.startsWith('/') || path.startsWith('\\\\') || /^[A-Za-z]:/.test(path)
}

/**
 * The folder a typed path names: an absolute path as it is, a relative one
 * taken from `start`, and a `~` path as typed, for the engine to expand.
 * `undefined` when nothing was typed.
 */
export function resolveTyped(text: string, start: string): string | undefined {
  const path = cleanTypedPath(text)
  if (path === '') return undefined
  if (path.startsWith('~')) return path
  if (isAbsolute(path)) return displayPath(path)
  let current = displayPath(start)
  for (const part of path.split(/[\\/]+/)) {
    if (part === '' || part === '.') continue
    current = part === '..' ? (parentOf(current) ?? current) : joinPath(current, part)
  }

  return current
}

/** A folder offered in the Add folder dialog, with when its repo last changed. */
export type Suggestion = { path: string; mtimeMs: number }

/**
 * The folders the Add folder dialog offers: those not in the list yet, most
 * recently changed first, at most `max`. None when fewer than `min` are left:
 * the dialog pads fewer than two options with Yes and No, so a dialog with
 * another option of its own (Browse…) takes one.
 */
export function pickSuggestions(
  candidates: readonly Suggestion[],
  rows: readonly Pick<FolderRow, 'path'>[],
  max = 3,
  min = 2,
): Suggestion[] {
  const picked = candidates
    .filter(one => !rows.some(row => samePath(row.path, one.path)))
    .sort((a, b) => b.mtimeMs - a.mtimeMs || folderName(a.path).localeCompare(folderName(b.path)))
    .slice(0, max)

  return picked.length < min ? [] : picked
}

/**
 * How Add folder adds: the engine's /add-dir, the desktop app's own folder
 * access (its `ccd_directory` server), or no way at all.
 */
export type AddRoute = 'add-dir' | 'app' | 'none'

/** The desktop app's MCP server that grants a session a folder, and its tool. */
export const APP_SERVER = 'ccd_directory'
export const APP_TOOL = 'request_directory'

/**
 * The route a host offers. /add-dir where the command list has it; else the
 * app's folder access where its server is connected or still connecting (a
 * fresh session may start before it is up; a failed call shows a toast);
 * else /add-dir in a terminal, or where the list couldn't be read, as before;
 * else none (a headless run).
 */
export function pickRoute(
  commands: readonly { name: string }[] | undefined,
  servers: readonly { name: string; state: string }[] | undefined,
  isInteractive: boolean,
): AddRoute {
  if (commands?.some(one => one.name === 'add-dir') === true) return 'add-dir'
  const isAppUp = (state: string) => state === 'connected' || state === 'pending'
  if (servers?.some(one => one.name === APP_SERVER && isAppUp(one.state)) === true) return 'app'
  if (isInteractive || commands === undefined) return 'add-dir'

  return 'none'
}

/**
 * Why the app didn't add a folder, for a toast: a refusal's reason without
 * the engine's prefix (`… hook error: <reason>`), or the text of a failed
 * answer.
 */
export function appProblem(path: string | undefined, reason: string): string {
  const cut = /hook error:\s*(.*)$/s.exec(reason)?.[1] ?? reason
  const text = cut.trim() === '' ? 'the app refused.' : cut.trim()

  return `Couldn't add ${path ?? 'a folder'}: ${text}`
}

/**
 * Why a folder can't be added, or `undefined` when it can: already in the
 * list, not found (`kind` undefined), or not a folder.
 */
export function addProblem(path: string, kind: string | undefined, rows: readonly Pick<FolderRow, 'path'>[]): string | undefined {
  if (rows.some(row => samePath(row.path, path))) return `${path} is already in this session.`
  if (kind === undefined) return `${path} wasn't found.`
  if (kind !== 'dir') return `${path} isn't a folder.`

  return undefined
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
  else if (rows.length === 1) lines.push('No added folders: /folders add <path> adds one.')

  return lines.join('\n')
}
