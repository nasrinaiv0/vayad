import {Fragment} from 'react';

/** A long email address goes to the next line after a dot or before the @, not in the middle of a word. */
export function Address({email}: {email: string}) {
  const parts = email.match(/@?[^.@]*\.?/g)?.filter(Boolean) ?? [email];
  return parts.map((part, i) => <Fragment key={i}>{i > 0 && <wbr/>}{part}</Fragment>);
}
