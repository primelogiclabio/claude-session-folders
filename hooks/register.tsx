import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BranchState } from '../types'
import type { EngineDirectory, Suggestion } from './folders'
import {
  addProblem,
  branchFromShowCurrent,
  branchLabel,
  clipMiddle,
  folderName,
  formatList,
  isCommandMissing,
  joinPath,
  mergeFolders,
  parentOf,
  pickSuggestions,
  resolveTyped,
  samePath,
} from './folders'
import type { SeasonSetting } from './season'
import { FESTIVE_REFRESH, FESTIVE_START, festiveHeader, festiveLabel, isFestive, seasonSetting } from './season'

const PANE = 'session-folders'
const TITLE = 'Session folders'
const RULES = { plugin: 'engine', key: 'rules' } as const
const GIT_TIMEOUT_MS = 5000
const ASK = 'Which folder should this session add?'
const ASK_HEADER = 'Add folder'
// Sibling folders checked for a repo, at most: a bound on the stats.
const MAX_SIBLINGS = 200

const HELP = [
  '/folders             show or hide the Session folders pane',
  '/folders show        show it',
  '/folders hide        hide it',
  '/folders text        print the list here, with branches',
  '/folders add         choose a folder to add: a sibling repo, or any path',
  '/folders add <path>  add that folder; a relative path starts at the start folder',
  "Adding runs the engine's /add-dir, with its own checks and questions. Branches are read again after each turn.",
  'From 1 December to 6 January the pane dresses up: coal is no git, lost in the snow is missing,',
  'snowed in is no answer, off the sleigh is detached. Seasonal touches in /config: auto, off or always.',
].join('\n')

// Kept in the session's $.state, so a reload of the mod keeps what it drew.
// Change a shape tag when that value's fields change: it declines what an
// earlier version stored.
const startFolder = atom({ plugin: 'session-folders', key: 'startFolder' } as const, '')
const folders = atom({ plugin: 'session-folders', key: 'folders' } as const, [], { shape: 'folders-2' })
const listHidden = atom({ plugin: 'session-folders', key: 'listHidden' } as const, false)
const gitMissing = atom({ plugin: 'session-folders', key: 'gitMissing' } as const, false)
const refreshedAt = atom({ plugin: 'session-folders', key: 'refreshedAt' } as const, 0)

// Module state: a reload runs register and session.start again.
let isShowPane = true
let season: SeasonSetting = 'auto'
let isShown = false
// Each branch read takes the next number; a read that a later one overtook
// writes nothing.
let generation = 0

// The kept start folder, or the session's folder before the first start kept one.
async function startPath($: EngineInterface): Promise<string> {
  const kept = await read($, startFolder)

  return kept === '' ? $.session.cwd() : kept
}

// Rebuilds the rows from the start folder and the engine's list, keeping each
// known folder's branch. `dirs` is the list when a change hands it over;
// otherwise it is read.
async function updateList($: EngineInterface, dirs?: readonly EngineDirectory[] | null): Promise<void> {
  const start = await startPath($)
  const list = dirs === undefined ? (await $.state.get(RULES)).value?.directories : (dirs ?? undefined)
  await update($, folders, rows => mergeFolders(start, list, rows))
  await update($, listHidden, () => list === undefined)
}

type Read = { branch: BranchState; isGitMissing?: true }

async function git($: EngineInterface, cwd: string, args: string[]) {
  return $.process.run(['git', ...args], { cwd, timeoutMs: GIT_TIMEOUT_MS })
}

// One folder's git state. The folder is checked first: git started in a
// missing folder fails to start just as a missing git does.
async function readBranch($: EngineInterface, path: string): Promise<Read> {
  const isDir = await $.fs.stat(path).then(
    stat => stat.kind === 'dir',
    () => false,
  )
  if (!isDir) return { branch: { kind: 'missing' } }
  try {
    const branch = branchFromShowCurrent(await git($, path, ['branch', '--show-current']))
    if (branch.kind !== 'detached') return { branch }
    const head = await git($, path, ['rev-parse', '--short', 'HEAD'])

    return { branch: { kind: 'detached', sha: head.exitCode === 0 ? head.stdout.trim() : '' } }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (isCommandMissing(message)) return { branch: { kind: 'unknown' }, isGitMissing: true }

    // No answer in time, or $.process refused: shown as `?`.
    return { branch: { kind: 'unknown' } }
  }
}

// Reads every folder's branch at once and writes what a newer read hasn't
// already replaced.
async function readBranches($: EngineInterface): Promise<void> {
  const mine = ++generation
  const rows = await read($, folders)
  const reads = await Promise.all(rows.map(async row => ({ path: row.path, ...(await readBranch($, row.path)) })))
  if (mine !== generation) return
  await update($, folders, current =>
    current.map(row => {
      const found = reads.find(one => samePath(one.path, row.path))

      return found === undefined ? row : { ...row, branch: found.branch }
    }),
  )
  await update($, gitMissing, () => reads.some(one => one.isGitMissing === true))
  await update($, refreshedAt, () => Date.now())
}

// Runs a branch read without holding the event that asked for it.
function readBranchesLater($: EngineInterface): void {
  void readBranches($).catch(() => undefined)
}

// The start folder's sibling repos not in the session, for the dialog. A
// parent that can't be listed, or a sibling that can't be looked at, offers
// nothing.
async function siblingRepos($: EngineInterface): Promise<Suggestion[]> {
  const parent = parentOf(await startPath($))
  if (parent === undefined) return []
  const entries = await $.fs.list(parent).catch(() => [])
  const dirs = entries.filter(entry => entry.kind === 'dir' && !entry.name.startsWith('.')).slice(0, MAX_SIBLINGS)
  const found = await Promise.all(
    dirs.map(async entry => {
      const path = joinPath(parent, entry.name)
      const git = await $.fs.stat(joinPath(path, '.git')).catch(() => undefined)

      return git === undefined ? undefined : { path, mtimeMs: git.mtimeMs }
    }),
  )

  return pickSuggestions(
    found.filter(one => one !== undefined),
    await read($, folders),
  )
}

// Why the folder can't be added, or undefined. A `~` path is the engine's
// to expand and check.
async function checkAdd($: EngineInterface, path: string): Promise<string | undefined> {
  await updateList($)
  const rows = await read($, folders)
  if (path.startsWith('~')) return addProblem(path, 'dir', rows)
  const stat = await $.fs.stat(path).catch(() => undefined)

  return addProblem(path, stat?.kind, rows)
}

// Runs /add-dir as if typed, without waiting: it is queued until the session
// is idle. Where a mod can't run it, the command goes in the prompt box for
// the person to send.
function runAddDir($: EngineInterface, path: string): void {
  void $.command.run({ command: 'add-dir', args: path }).catch(async () => {
    const command = `/add-dir ${path}`
    const filled = await $.prompt.fill({ text: command }).catch(() => undefined)
    if (filled?.isFilled !== true) $.ui.toast(`Type ${command} to add it.`)
  })
}

// Add folder: asks which folder, checks it, then runs /add-dir. A dismissed
// dialog adds nothing.
async function askAndAdd($: EngineInterface): Promise<void> {
  await updateList($)
  const suggestions = await siblingRepos($)
  const names = suggestions.map(one => folderName(one.path))
  const answer = await $.ui
    .ask(ASK, names.length === 0 ? { header: ASK_HEADER } : { header: ASK_HEADER, options: names })
    .catch(() => undefined)
  if (answer === undefined) return
  const picked = suggestions.find(one => folderName(one.path) === answer)
  // With nothing to offer, the dialog shows its own Yes and No.
  if (picked === undefined && names.length === 0 && (answer === 'Yes' || answer === 'No')) {
    $.ui.toast("Add folder: type the folder's path under Other.")

    return
  }
  const path = picked?.path ?? resolveTyped(answer, await startPath($))
  if (path === undefined) return
  const problem = await checkAdd($, path)
  if (problem !== undefined) {
    $.ui.toast(problem)

    return
  }
  runAddDir($, path)
}

function askAndAddLater($: EngineInterface): void {
  void askAndAdd($).catch(() => undefined)
}

// Runs `fn` once the /folders run that asked has answered: a command a
// command.run hook runs would wait on the turn that hook holds, so the
// engine refuses it there.
function afterCommand($: EngineInterface, fn: () => void): void {
  $.clock.after(0, fn)
}

async function openPane($: EngineInterface) {
  const opened = await $.ui.open({ id: PANE, title: TITLE })
  isShown = opened.isPlaced

  return opened
}

export const register: Register = (on, options) => {
  isShowPane = options.showPane !== false
  season = seasonSetting(options.season)

  on('session.start', async ($, e, next) => {
    // $.session.cwd() follows the shell's cd, and a reload raises
    // session.start again: the first start's folder is the one kept.
    if ((await read($, startFolder)) === '') await update($, startFolder, () => e.cwd)
    await updateList($)
    readBranchesLater($)

    await $.command.register({
      name: 'folders',
      description: 'Show or hide the Session folders pane: every folder this session can reach, with its branch',
      argumentHint: '[show|hide|text|add <path>|help]',
    })

    // Not gated on isInteractive: the desktop app hosts sessions through the
    // SDK, where it is false. With no surface yet the pane waits undrawn.
    if (isShowPane) void openPane($)

    return next(e)
  })

  // The engine's folder list changed: an /add-dir, a settings change.
  on('state.set', { plugin: 'engine', key: 'rules' }, async ($, e, next) => {
    const result = await next(e)
    await updateList($, e.value?.directories ?? null)
    readBranchesLater($)

    return result
  }).catch(($, e, next) => next(e))

  // Branches change when git runs, which happens in turns. A subagent's turn
  // ends inside the main one, which reads them all after it.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) readBranchesLater($)

    return result
  }).catch(($, e, next) => next(e))

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) isShown = false

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'folders' }, async ($, e) => {
    const args = e.args.trim()
    const verb = args.toLowerCase()
    const word = verb.split(/\s+/)[0] ?? ''

    if (word === 'add') {
      const typed = args.slice(word.length)
      if (typed.trim() === '') {
        afterCommand($, () => askAndAddLater($))

        return { text: 'Add folder: choose a folder, or type its path under Other.' }
      }
      const path = resolveTyped(typed, await startPath($))
      if (path === undefined) return { text: HELP }
      const problem = await checkAdd($, path)
      if (problem !== undefined) return { text: problem }
      afterCommand($, () => runAddDir($, path))

      return { text: `Adding ${path} with /add-dir.` }
    }

    await updateList($)
    await readBranches($)
    const text = formatList(await read($, folders), await read($, listHidden), await read($, gitMissing))

    if (verb === 'help' || verb === '?') return { text: HELP }
    if (verb === 'text' || verb === 'list') return { text }
    if (verb === 'hide' || verb === 'close' || (verb === '' && isShown)) {
      await $.ui.close({ id: PANE })
      isShown = false

      return { text: 'Session folders pane hidden. /folders shows it again.' }
    }
    if (verb !== '' && verb !== 'show' && verb !== 'open') return { text: `Unknown option "${verb}".\n${HELP}` }

    const opened = await openPane($)

    return { text: opened.isPlaced ? 'Session folders pane shown.' : text }
  }).catch(($, e, next) => ({
    text: `session-folders: /folders failed${next.error ? `: ${next.error.message}` : ''}.`,
  }))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const rows = await read($, folders)
    const isListHidden = await read($, listHidden)
    const isGitMissing = await read($, gitMissing)
    const width = Math.max(20, e.props.bodyColumns)
    // Checked at each draw, so the season starts and ends by itself.
    const isFestivePane = isFestive(season, new Date())
    const mark = isFestivePane ? FESTIVE_START : ' start'

    return (
      <Box flexDirection="column" width={width}>
        <Text bold>{isFestivePane ? festiveHeader(rows.length) : `${rows.length} ${rows.length === 1 ? 'folder' : 'folders'}`}</Text>
        {rows.map(row => {
          const label = isFestivePane ? festiveLabel(row.branch, isGitMissing) : branchLabel(row.branch, isGitMissing)
          const isPlain = row.branch.kind !== 'branch' && row.branch.kind !== 'detached'
          const room = width - (label === '' ? 0 : label.length + 2) - (row.isStart ? mark.length : 0)

          return (
            <Box key={row.path} flexDirection="row">
              <Text>{clipMiddle(row.path, Math.max(8, room))}</Text>
              {label !== '' && <Text dimColor={isPlain}>{`  ${label}`}</Text>}
              {row.isStart && <Text dimColor>{mark}</Text>}
            </Box>
          )
        })}
        {isGitMissing && <Text dimColor>git not found: branches are not shown.</Text>}
        {isListHidden ? (
          <Box marginTop={1}>
            <Text dimColor>This host doesn't share the session's added folders.</Text>
          </Box>
        ) : (
          rows.length <= 1 && (
            <Box marginTop={1}>
              <Text dimColor>No added folders: Add folder adds one.</Text>
            </Box>
          )
        )}
        <Box marginTop={1} flexDirection="row" columnGap={2}>
          <Button key="add" label="Add folder" hotkey="a" onPress={() => askAndAddLater($)} />
          <Button
            key="refresh"
            label={isFestivePane ? FESTIVE_REFRESH : 'Refresh'}
            hotkey="r"
            onPress={() => readBranchesLater($)}
          />
        </Box>
      </Box>
    )
  })
}
