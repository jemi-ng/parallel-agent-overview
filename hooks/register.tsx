import type { Register } from 'claude-code'
import { registerReporter } from './reporter'
import { registerPoller } from './poller'

export const register: Register = (on) => {
  registerReporter(on)
  registerPoller(on)
}
