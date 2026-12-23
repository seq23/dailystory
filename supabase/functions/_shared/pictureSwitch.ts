// The one answer to "are pictures on?", asked by every path that could make one and by the
// daily check, so they cannot disagree. Pictures need the switch at exactly "on" and a key.
// "no-key": switched on, but the key is gone. Anything else, or unreadable, is off.
export function pictureSwitch(): 'on' | 'off' | 'no-key' {
  try {
    if (Deno.env.get('STORY_PICTURES') !== 'on') return 'off';
    return Deno.env.get('RUNWARE_API_KEY')?.trim() ? 'on' : 'no-key';
  } catch {
    return 'off';
  }
}
