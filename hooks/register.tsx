import type { Register } from 'claude-code'
import { registerReporter } from './reporter'
import { registerPoller } from './poller'
import { registerPane } from './pane'

export const register: Register = (on) => {
  registerReporter(on)
  registerPoller(on)
  registerPane(on)
}
