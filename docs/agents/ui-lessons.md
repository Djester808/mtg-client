# UI lessons for agents

Each line is one mistake an earlier review found, then what to do; the note in brackets names the check that already covers it, if there is one.
A lesson a script can measure becomes a check and is removed from this file: when you add a check, delete its line.

## Scope and proof

- Keep the diff small: for every file you changed, say in the report why the task needs it. Undo the ones it does not. [no check]
- Report what a check did NOT cover. "Compiles" is not "works on screen". [no check]
- An older client or saved copy without a new field must keep working and must not wipe the new field on its next save. Test it with data already stored. [no check]
- A value computed two ways (header count, filter count, chart total) must name the same thing or be labelled differently. [no check]
- Name a test for the behaviour, and check the case where the old code would also pass. [no check]

## Screens

- Names wrap; they are never cut to an ellipsis or a letter. Check 320 px at 200% text. [`noCutText`, `sweep` and `textScale` in `playwright/support/kit.ts`; `tools/check-may-truncate.js` lists every allowed ellipsis]
- Text over card art must reach 4.5:1 over a white picture, not only over a dark one. Use the shared scrims. [`readInk` with `pictures` (grey 255) and `faintInks`]
- Text is at least 12 px at 100%, legends, axis labels and badges included. [`readInk` returns each text's `px`, but no check fails on size alone: assert it in the spec]
- A toggle that opens a panel shows that it is open (look and `aria-expanded`). [no check]
- Hovering or zooming must not add a scrollbar to the page or dialog. [`noHorizontalScroll` covers sideways scroll only]
- Accents mark the main thing only: tags, initials and secondary labels stay quiet, so they do not outshine the name. [no check]
- Chart columns keep the set gap (6 px, 4 px on a phone) at every width; few columns stay together at the left, never spread out. Bars keep true proportions. Labels sit beside marks, not over them. [`noOverlappingText` covers labels drawn over each other; gaps and proportions have no check]
- Controls over a card tile stay slim. They must not cover the art. [no check]
- The same concept (a bracket colour, a control, a dialog) uses the one shared token or part everywhere. Search for it before writing one. [`tools/check-literal-colours.js`, `tools/check-shared-treatments.js`, `tools/check-undefined-tokens.js`; `ctlHeight` for control height. Finding the shared part first is on you]
- Cover every state: loading, empty, error, missing art, one item, very many items, longest name. [`tools/check-ui-states.js` fails a changed screen that is not registered in the capture harness; `routeFixtures({ worstCase })` supplies the long names and the 0, 1 and 1234 counts]
