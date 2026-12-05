import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { EngineDirectory } from './folders'
import { clipMiddle, formatList, mergeFolders } from './folders'

const PANE = 'session-folders'
const TITLE = 'Session folders'
const RULES = { plugin: 'engine', key: 'rules' } as const

const HELP = [
  '/folders          show or hide the Session folders pane',
  '/folders show     show it',
  '/folders hide     hide it',
  '/folders text     print the list here',
  'Folders are added with /add-dir <path>.',
].join('\n')

// Kept in the session's $.state, so a reload of the mod keeps what it drew.
// Change a shape tag when that value's fields change: it declines what an
// earlier version stored.
const startFolder = atom({ plugin: 'session-folders', key: 'startFolder' } as const, '')
const folders = atom({ plugin: 'session-folders', key: 'folders' } as const, [], { shape: 'folders-1' })
const listHidden = atom({ plugin: 'session-folders', key: 'listHidden' } as const, false)

// Module state: a reload runs register and session.start again.
let isShowPane = true
let isShown = false

// Rebuilds the rows from the start folder and the engine's list. `dirs` is
// the list when a change hands it over; otherwise it is read.
async function refresh($: EngineInterface, dirs?: readonly EngineDirectory[] | null): Promise<void> {
  const kept = await read($, startFolder)
  const start = kept === '' ? await $.session.cwd() : kept
  const list = dirs === undefined ? (await $.state.get(RULES)).value?.directories : (dirs ?? undefined)
  await update($, folders, () => mergeFolders(start, list))
  await update($, listHidden, () => list === undefined)
}

async function openPane($: EngineInterface) {
  const opened = await $.ui.open({ id: PANE, title: TITLE })
  isShown = opened.isPlaced

  return opened
}

export const register: Register = (on, options) => {
  isShowPane = options.showPane !== false

  on('session.start', async ($, e, next) => {
    // $.session.cwd() follows the shell's cd, and a reload raises
    // session.start again: the first start's folder is the one kept.
    if ((await read($, startFolder)) === '') await update($, startFolder, () => e.cwd)
    await refresh($)

    await $.command.register({
      name: 'folders',
      description: 'Show or hide the Session folders pane: every folder this session can reach',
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
    await refresh($, e.value?.directories ?? null)

    return result
  }).catch(($, e, next) => next(e))

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) isShown = false

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'folders' }, async ($, e) => {
    const verb = e.args.trim().toLowerCase()
    await refresh($)
    const text = formatList(await read($, folders), await read($, listHidden))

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
    const { Box, Text } = $.ui.resolve(e)
    const rows = await read($, folders)
    const isListHidden = await read($, listHidden)
    const width = Math.max(20, e.props.bodyColumns)
    const mark = ' start'

    return (
      <Box flexDirection="column" width={width}>
        <Text bold>
          {rows.length} {rows.length === 1 ? 'folder' : 'folders'}
        </Text>
        {rows.map(row => (
          <Box key={row.path} flexDirection="row">
            <Text>{clipMiddle(row.path, width - (row.isStart ? mark.length : 0))}</Text>
            {row.isStart && <Text dimColor>{mark}</Text>}
          </Box>
        ))}
        {isListHidden ? (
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
      </Box>
    )
  })
}
