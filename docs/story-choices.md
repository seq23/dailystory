# Pick what happens next

An ongoing Premium story shows three choices below its newest page. Each button
is at least 56px tall, wraps its text, and stacks on a phone. A tap writes the
next page along that action. Previous pages can be reread without generating a
new branch. Finish Story asks how the story should end (below).

The page model appends `<choices>["action", "action", "action"]</choices>` to
the same answer. The handler removes this metadata before validating, rewriting,
splitting or returning story text. The response carries a separate `choices`
array; `config.selectedChoice` carries the tapped action into the next request.
The existing provider routing and fallback order are unchanged. No additional
model call generates choices; ongoing page requests reserve 120 output tokens
for the metadata.

Choice limits use the shared reading-grade profile. Early readers get simpler,
shorter options. Missing, malformed, duplicated, empty or oversized options fall
back to three fixed safe actions. Backup and emergency pages offer those same
fixed choices and prepend the selected action when continuing offline content.
Old cached contexts without choices also render the safe options.

Guests retain the existing six-page display limit and next-story action. Choices
are hidden for guests, completed stories and previous pages. Existing story-request
free text remains unchanged.

Coverage: `src/test/guards/story-choices.test.tsx` and the fully mocked phone
journey in `e2e/story-choices.spec.ts`. Parsing, forwarding and button-submission
regressions were each deliberately introduced, observed failing, and restored.

## How it ends

Finish Story (Premium, the same people who had it before) opens one full screen:
Home and cozy, Everyone cheers, Find something new, Surprise me and Keep
reading. A tap writes the ending at once; Surprise me picks one of the three at
random. Speakers read a label only when the screen language is English, and
nothing plays unasked.

The app sends `config.endingKind` (`home`, `cheer` or `find`). The server keeps
its own list: any other value, a free session or an ongoing page is ignored. A
known kind adds that kind's fixed line and one gentle-ending rule to the system
prompt, and the response echoes `metadata.endingKind`. The last-page request asks
for the ending only (no "never conclude" block, no "next action" message), and a
written home or cheer ending closes on fixed plain words ("Home to rest. The
end." / "Hooray for everyone! The end."), because real runs on pre-reader pages
often wrote one more page of the story instead. If no written ending
arrives in 35 seconds, or the answer is an error, a backup page or has no
matching echo, the reader shows the ready-made ending of the same kind from
`supabase/functions/_shared/storyEndings.ts`. The pick is not stored, logged or
sent to analytics. Until the story function is deployed, every ending is the
ready-made one.

Coverage: `src/test/guards/story-endings.test.tsx`,
`src/test/guards/story-endings-server.test.ts` and `e2e/story-endings.spec.ts`.

