# Delete on request: what ElevenLabs may still hold

Time-2-Read used ElevenLabs for reading aloud and for voice mode until December 23, 2026
(linked and school read-aloud until December 5, 2026). Deleting an account in the app removes
the account, saved stories and saved story audio. It does not reach ElevenLabs. These steps do,
for a parent or school who writes to privacy@time-2-read.com.

The owner does this by hand, with the ElevenLabs key kept in the secret store, within 30 days.

## 1. Check who is asking

The request comes from the account's own email address, or from the school's named contact.
If they also want the account deleted, point them to Grown-up settings, Delete Account.

## 2. Voice-mode call records

These records carry no account or child id, so one family's calls cannot be picked out.
Voice mode is switched off and nothing reads them, so delete every record from voice mode for
the app's voice agent:

1. List them with `GET /v1/convai/conversations?agent_id=<the app's agent id>`, page through.
2. Remove each with `DELETE /v1/convai/conversations/{conversation_id}`.

The conversation text is also deleted by ElevenLabs on its own after 30 days.

## 3. Old read-aloud text

1. Search by the child's first name: `GET /v1/history?search=<first name>&date_before_unix=1798070400`
   (items from before December 24, 2026). Page through.
2. Read each item's text. Keep to Time-2-Read story text: the ElevenLabs account may hold other work.
3. Remove each with `DELETE /v1/history/{history_item_id}`.

A story about another child with the same first name may be removed too. Nothing in the app
reads this history, so no family loses anything. A single tapped word carries no name and
cannot be traced to anyone.

## 4. Answer

Reply to the person who asked: what was deleted, on what date, and that only what could be
traced to the child was found by name.

API reference: [delete a conversation](https://elevenlabs.io/docs/api-reference/conversations/delete),
[list history](https://elevenlabs.io/docs/api-reference/history/list),
[delete a history item](https://elevenlabs.io/docs/api-reference/history/delete).
