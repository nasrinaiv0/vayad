/** Saves a form. With nothing left to save it is dimmed, not switched off, so whoever just pressed it keeps the focus. The form itself ignores the press. */
export function SaveButton({label, changed, busy}: {label: string; changed: boolean; busy: boolean}) {
  return <button type="submit" className={'button primary' + (changed || busy ? '' : ' is-idle')} disabled={busy} aria-disabled={!changed}>{busy ? 'Saving…' : label}</button>;
}
