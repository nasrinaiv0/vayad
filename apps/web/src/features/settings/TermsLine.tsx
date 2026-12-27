import {useEffect} from 'react';
import {termsWereShown} from '../../lib/termsAcceptance';

/** On the sign-in form, above the links to both documents. */
export function TermsLine({usingPassword}: {usingPassword: boolean}) {
  useEffect(termsWereShown, []);
  const introduction = usingPassword ? 'Passwords work for existing accounts.' : 'New here? Signing in creates your account.';
  return <p className="field-hint signin-fine">{introduction} By continuing you agree to the Terms of Service.
    The Privacy Policy explains how we use your data.</p>;
}
