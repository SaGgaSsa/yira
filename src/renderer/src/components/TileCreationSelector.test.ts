import { getTileCreationActions } from './TileCreationSelector'

let notePickerOpened = 0

const actions = getTileCreationActions({
  canCreateNote: true,
  canCreateBrowser: true,
  canCreateTimer: false,
  onCreateNote: () => { notePickerOpened += 1 },
})

if (actions.map(({ id }) => id).join(',') !== 'terminal,note,browser') {
  throw new Error('the selector must expose the same available tile actions')
}

const note = actions.find(({ id }) => id === 'note')
if (note && 'submenu' in note) {
  throw new Error('the selector Note action must open the shared creation picker instead of rendering its own menu')
}

note?.onClick()
if (notePickerOpened !== 1) {
  throw new Error('the selector must open the shared note creation picker')
}

let createdAgent = 0
const withAgent = getTileCreationActions({
  canCreateAgent: true,
  canCreateNote: false,
  canCreateBrowser: false,
  canCreateTimer: false,
  onCreateAgent: () => { createdAgent += 1 },
})
if (withAgent.map(({ id }) => id).join(',') !== 'terminal,agent') {
  throw new Error('the selector must expose the agent action next to terminal when an agent provider is available')
}
withAgent.find(({ id }) => id === 'agent')?.onClick()
if (createdAgent !== 1) {
  throw new Error('the selector agent action must create an agent tile')
}
