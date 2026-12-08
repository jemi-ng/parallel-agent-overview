import type { Register } from 'claude-code'
import { registerReporter } from './reporter'

export const register: Register = (on) => {
  registerReporter(on)
}
