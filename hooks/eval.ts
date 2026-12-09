import { formatEval, runEval, type EvalReply } from './core/eval'
import { stripFrontmatter } from './core/themes'

const EXAMPLE_REL = 'examples/agent-inbox-themes/SKILL.md'
export const EVAL_NO_RULES = `Couldn't read the example rules at ${EXAMPLE_REL}, so the eval didn't run.`

/** One Haiku call for the eval; a throw is caught by `runEval` and counted as wrong. */
async function askHaiku($: any, prompt: string): Promise<EvalReply> {
  return (await $.model.complete({ model: 'haiku', prompt })) as EvalReply
}

/**
 * `/inbox eval`: sort the made-up set twice, without rules and with the plugin's own example
 * rules (never the person's), and report both runs and PASS or FAIL.
 */
export async function evalAnswer($: any): Promise<string> {
  let rules: string
  try {
    rules = stripFrontmatter(String(await $.fs.read(`${$.plugin.root}/${EXAMPLE_REL}`)))
  } catch {
    return EVAL_NO_RULES
  }
  const complete = (prompt: string) => askHaiku($, prompt)
  const noRules = await runEval(complete, null)
  const withRules = await runEval(complete, rules)
  return formatEval(noRules, withRules)
}
