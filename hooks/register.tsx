import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BranchState } from '../types'
import type { EngineDirectory } from './folders'
import { branchFromShowCurrent, branchLabel, clipMiddle, formatList, isCommandMissing, mergeFolders, samePath } from './folders'
import type { SeasonSetting } from './season'
import {
  ART_MIN_WIDTH,
  ART_WIDTH,
  FESTIVE_REFRESH,
  FESTIVE_START,
  SVG_SCALE,
  festiveHeader,
  festiveLabel,
  isFestive,
  seasonSetting,
  sprocket,
} from './season'
import type { Pixel } from './sprite'
import { SPRITE_HEIGHT, SPRITE_WIDTH, rasterCells, sprocketPixels, svgOf } from './sprite'

const PANE = 'session-folders'
const TITLE = 'Session folders'
const RULES = { plugin: 'engine', key: 'rules' } as const
const GIT_TIMEOUT_MS = 5000

const HELP = [
  '/folders          show or hide the Session folders pane',
  '/folders show     show it',
  '/folders hide     hide it',
  '/folders text     print the list here, with branches',
  'Folders are added with /add-dir <path>. Branches are read again after each turn.',
  'From 1 December to 6 January Sprocket the reindeer minds the pane: coal is no git, lost in the snow is missing,',
  'snowed in is no answer, off the sleigh is detached. Seasonal character in /config: auto, off or always.',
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

// Rebuilds the rows from the start folder and the engine's list, keeping each
// known folder's branch. `dirs` is the list when a change hands it over;
// otherwise it is read.
async function updateList($: EngineInterface, dirs?: readonly EngineDirectory[] | null): Promise<void> {
  const kept = await read($, startFolder)
  const start = kept === '' ? await $.session.cwd() : kept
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
      argumentHint: '[show|hide|text|help]',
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
    const verb = e.args.trim().toLowerCase()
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
    const elements = $.ui.resolve(e)
    const { Box, Text, Button } = elements
    const rows = await read($, folders)
    const isListHidden = await read($, listHidden)
    const isGitMissing = await read($, gitMissing)
    const width = Math.max(20, e.props.bodyColumns)
    // Checked at each draw, so the season starts and ends by itself.
    const isFestivePane = isFestive(season, new Date())
    const mark = isFestivePane ? FESTIVE_START : ' start'
    const mood = isFestivePane ? sprocket(rows, { isGitMissing, isListHidden }) : undefined

    // Sprocket himself: half-block cells in the terminal, an SVG elsewhere;
    // a pane too narrow for him, or a surface with neither, keeps his line.
    // Asked by surface: resolve hands every surface a Raster, a fragment off
    // the terminal.
    const drawSprocket = (pixels: Pixel[][]) => {
      if (e.surface === 'terminal' && 'Raster' in elements) {
        const { Raster } = elements
        const { columns, rows: cellRows, cells } = rasterCells(pixels)

        return (
          <Box width={ART_WIDTH}>
            <Raster key="sprocket" columns={columns} rows={cellRows} cells={cells} />
          </Box>
        )
      }
      if (e.surface !== 'terminal' && 'Svg' in elements) {
        const { Svg } = elements

        return (
          <Box marginRight={2}>
            <Svg
              source={svgOf(pixels, SVG_SCALE)}
              alt="Sprocket the reindeer"
              width={SPRITE_WIDTH * SVG_SCALE}
              height={SPRITE_HEIGHT * SVG_SCALE}
            />
          </Box>
        )
      }

      return null
    }
    const art = mood !== undefined && width >= ART_MIN_WIDTH ? drawSprocket(sprocketPixels(mood.face)) : null

    return (
      <Box flexDirection="column" width={width}>
        {mood !== undefined && (
          <Box flexDirection="row" marginBottom={1}>
            {art}
            <Box width={art === null ? width : width - ART_WIDTH}>
              <Text>{mood.line}</Text>
            </Box>
          </Box>
        )}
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
        {/* In season, Sprocket's line says what these notes do. */}
        {!isFestivePane && isGitMissing && <Text dimColor>git not found: branches are not shown.</Text>}
        {isFestivePane ? null : isListHidden ? (
          <Box marginTop={1}>
            <Text dimColor>This host doesn't share the session's added folders.</Text>
          </Box>
        ) : (
          rows.length <= 1 && (
            <Box marginTop={1}>
              <Text dimColor>No added folders: /add-dir &lt;path&gt; adds one.</Text>
            </Box>
          )
        )}
        <Box marginTop={1}>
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
