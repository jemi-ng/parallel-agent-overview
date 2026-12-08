import { expect, test } from 'claude-code/testing'
import { parseAppGroups } from '../hooks/core/app-groups'

/** The shape the desktop app keeps its sidebar groups in (made-up ids and names). */
const config = (scopes: Record<string, unknown>) => ({ preferences: { epitaxyPrefs: { 'dframe-group-scopes': scopes } } })

test('parseAppGroups reads code groups and their chats from every scope', () => {
  const groups = parseAppGroups(config({
    'acct/org1': {
      groups: [{ id: 'cg-1', name: 'Job hunt', mode: 'code' }, { id: 'cg-2', name: 'Chat stuff', mode: 'chat' }],
      assignments: { 'code:local_a': 'cg-1', 'chat:xyz': 'cg-2', 'code:local_b': 'cg-missing' },
    },
    'acct/org2': { groups: [{ id: 'cg-3', name: 'YouTube', mode: 'code' }], assignments: { 'code:local_c': 'cg-3' } },
  }))
  expect(groups).toEqual({ names: ['Job hunt', 'YouTube'], byLocalId: { local_a: 'Job hunt', local_c: 'YouTube' } })
})

test('parseAppGroups gives nothing for a missing or odd config', () => {
  const none = { names: [], byLocalId: {} }
  expect(parseAppGroups(null)).toEqual(none)
  expect(parseAppGroups({ preferences: {} })).toEqual(none)
  expect(parseAppGroups(config({ x: { groups: 'no', assignments: 3 } }))).toEqual(none)
  expect(parseAppGroups(config({ x: { groups: [{ id: 'cg-1', name: '  ', mode: 'code' }], assignments: { 'code:local_a': 'cg-1' } } }))).toEqual(none)
})
