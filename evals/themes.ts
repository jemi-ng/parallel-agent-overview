/**
 * A made-up eval set for section sorting: 20 invented sessions across 5 sections.
 * Every name, company and prompt here is fictional. See evals/README.md.
 */
import type { EvalCase } from '../hooks/core/themes'

/** The day every case is asked on, so "due Friday" has one right answer. A Wednesday. */
export const EVAL_TODAY = '2026-12-09'

/** The sections each prompt lists as existing, the way the live classifier does. */
export const EVAL_THEMES: string[] = ['Job hunt', 'Agent inbox', 'YouTube', 'Home admin', 'Learning']

const at = (name: string, project: string, firstPrompt: string) => ({ name, project, firstPrompt, today: EVAL_TODAY })

export const EVAL_CASES: EvalCase[] = [
  // Job hunt
  { input: at('Tailor CV for data role', 'job-search', 'Tailor my CV for the junior data analyst role at Fernleaf Analytics. The application is due Friday.'),
    expectTheme: 'Job hunt', expectDue: '2026-12-11' },
  { input: at('Mock interview prep', 'job-search', 'Run a mock behavioural interview with me for a product engineer role at Corvid Labs.'),
    expectTheme: 'Job hunt' },
  // Ambiguous: a YouTube job, but a cover letter. Decided by the rule "cover letters go under Job hunt".
  { input: at('Cover letter for video editor job', 'No folder', 'Draft a cover letter for a video editor role at the Pebble and Pine YouTube channel.'),
    expectTheme: 'Job hunt' },
  { input: at('Salary expectations', 'No folder', 'What is a fair salary to ask for as a mid-level ML engineer at Halcyon Bio? The recruiter wants my number by Monday.'),
    expectTheme: 'Job hunt', expectDue: '2026-12-14' },

  // Agent inbox
  { input: at('Fix badge count', 'agent-inbox', 'The Needs you badge counts snoozed sessions too. Find and fix the bug.'),
    expectTheme: 'Agent inbox' },
  { input: at('Add deadline chips', 'agent-inbox', "Show each section's deadline as a chip in the inbox header. I want this shipped by Dec 18."),
    expectTheme: 'Agent inbox', expectDue: '2026-12-18' },
  { input: at('Pane flickers on refresh', 'agent-inbox', 'The inbox pane flickers every 3 seconds even when nothing changed.'),
    expectTheme: 'Agent inbox' },
  { input: at('Write inbox README', 'agent-inbox', 'Write the README for the inbox mod: what it does, how to install it, its commands.'),
    expectTheme: 'Agent inbox' },

  // YouTube
  { input: at('Script: home lab tour', 'channel', 'Write a 6-minute script for my home lab tour video. The script is due tomorrow.'),
    expectTheme: 'YouTube', expectDue: '2026-12-10' },
  { input: at('Thumbnail ideas', 'channel', "Give me five thumbnail concepts for the 'I automated my inbox' video."),
    expectTheme: 'YouTube' },
  // Ambiguous: about the Agent inbox app, in its folder, but a thumbnail. Decided by "thumbnails go under YouTube".
  { input: at('Agent Inbox demo thumbnail', 'agent-inbox', 'Design a thumbnail for the Agent Inbox demo video.'),
    expectTheme: 'YouTube' },
  { input: at('Series ideas for next year', 'No folder', 'Brainstorm a recurring series idea for my tech channel next year.'),
    expectTheme: 'YouTube' },

  // Home admin
  { input: at('Council tax letter', 'No folder', 'Help me reply to the council about the wrong band on my council tax bill. The reply is due by Jan 15.'),
    expectTheme: 'Home admin', expectDue: '2027-01-15' },
  { input: at('Compare energy tariffs', 'household', 'Compare these three energy tariffs for a two-bedroom flat.'),
    expectTheme: 'Home admin' },
  { input: at('Boiler service booking', 'household', 'Draft an email to book the annual boiler service with the landlord.'),
    expectTheme: 'Home admin' },
  { input: at('Budget sheet formulas', 'household', 'Fix the formulas in my monthly household budget spreadsheet.'),
    expectTheme: 'Home admin' },

  // Learning
  { input: at('Explain self-attention', 'ml-notes', 'Explain self-attention as if I know linear algebra but not transformers.'),
    expectTheme: 'Learning' },
  // Ambiguous: a kitchen question could be Home admin. Decided by "quick one-off questions go under Learning".
  { input: at('Quick question', 'No folder', 'How long do I boil an egg for a soft yolk?'),
    expectTheme: 'Learning' },
  { input: at('Course week 3 exercises', 'ml-course', 'Walk me through the week 3 gradient descent exercises. The problem set is due Jan 4.'),
    expectTheme: 'Learning', expectDue: '2027-01-04' },
  { input: at('Borrow checker error', 'rust-practice', "I'm learning Rust. Why does the borrow checker reject this loop?"),
    expectTheme: 'Learning' },
]
