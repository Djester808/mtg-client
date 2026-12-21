# Agent rules for mtg-client

`CLAUDE.md` is the standard. Read it before you change any file. Where it and nearby code
disagree, it wins. Do not restate its rules here; follow them.

Before you touch a screen, also read `docs/agents/ui-lessons.md`: one line per mistake that
earlier reviews found.

## Always

- Test first. Show each new test failing on the unchanged code, for the reason the change
  fixes, then passing. A test must fail if a condition, a boundary or a return value changes.
- Keep the diff small. Change only what the task needs. Put anything else you notice in your
  report, not in the diff.
- Use the shared tokens and shared parts only: colours, spacing, controls, dialogs, the capture
  kit in `playwright/support/kit.ts`. Search for one before you write a new one.
- Design at 375 px first. Controls are 36 px with a mouse and 44 px on touch. Text is at least
  12 px and reaches 4.5:1 contrast. Check keyboard, focus, forced colours and 200% text.
- Say what you did not check. "It compiles" and "the spec passes" do not mean "it works on
  screen". If you could not run something, name it and say why.
- Do not commit, push or open a pull request unless the task tells you to.
