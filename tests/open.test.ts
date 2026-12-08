import { expect, test } from 'claude-code/testing'
import { openTarget } from '../hooks/core/open'
import type { BoardSession } from '../hooks/core/types'

const base: BoardSession = {
  id: 'cli-123', name: 'x', cwd: '/Users/me/x', kind: 'interactive', surface: 'desktop',
  column: 'working', isUnknown: false, since: 0,
}

test('a session with a desktop id opens through the claude scheme', () => {
  expect(openTarget({ ...base, localId: 'local_abc' })).toEqual({ kind: 'open', url: 'claude://claude.ai/epitaxy/local_abc' })
})

test('a session without one copies the resume command', () => {
  expect(openTarget(base)).toEqual({ kind: 'copy', text: 'claude --resume cli-123' })
})
