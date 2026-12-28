import {useEffect} from 'react';
import {termsWereShown} from '../../lib/termsAcceptance';

/** On the sign-in form, above the links to both documents. */
export function TermsLine() {
  useEffect(termsWereShown, []);
  return <p className="field-hint signin-fine">New here? Signing in creates your account. By continuing you agree to the Terms of Service.
    The Privacy Policy explains how we use your data.</p>;
}
