import type { Register } from 'claude-code'

// Skeleton: the mod loads and hooks the session's start, where the folder
// list, the pane and /folders will be set up.
export const register: Register = on => {
  on('session.start', ($, e, next) => next(e))
}
