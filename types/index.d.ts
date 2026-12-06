// The values session-folders keeps in the session's $.state, so a plugin
// reload (/reload-plugins, an update) keeps the list it last drew.

/** What git says about a folder, as the pane shows it. */
export type BranchState =
  | { kind: 'branch'; name: string }
  | { kind: 'detached'; sha: string }
  /** Not inside a git repo. */
  | { kind: 'none' }
  /** The folder no longer exists. */
  | { kind: 'missing' }
  /** git gave no answer in time, or one the pane can't read. */
  | { kind: 'unknown' }
  /** Not read yet: a folder new to the list. */
  | { kind: 'reading' }

/** One row of the pane: a folder the session can reach. */
export type FolderRow = {
  path: string
  /** The folder the session started in, listed first. */
  isStart: boolean
  branch: BranchState
}

declare module 'claude-code' {
  interface PluginState {
    'session-folders': {
      /**
       * The folder the session started in, kept from the first session.start:
       * `$.session.cwd()` follows the shell's `cd`, and a reload starts again.
       */
      startFolder: string
      folders: Shaped<FolderRow[]>
      /** git couldn't be started. */
      gitMissing: boolean
      /** The host doesn't serve the engine's `rules` value. */
      listHidden: boolean
      /** When the branches were last read, in ms since the epoch. */
      refreshedAt: number
    }
  }
}
