import { expect, test } from 'claude-code/testing'

test('a session starts with the mod loaded', async ($, on) => {
  // Nothing sits beneath the plugin: this hook stands for the engine.
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  const started = await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true })

  expect(started).toEqual({ cwd: '/work/app' })
})
