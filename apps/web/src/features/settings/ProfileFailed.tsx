import {ErrorState} from '../../components/ui/primitives';
import {useProfile} from '../../lib/profile';

/** In place of a form for the business details. An empty form here would be saved over what the account holds. */
export function ProfileFailed() {
  const {retry} = useProfile();
  return <ErrorState message="Your business details didn’t load. They’re still in your account." onRetry={retry}/>;
}

/** The same in the editor, where the invoice can go on without them. */
export function ProfileMissing() {
  const {state, retry} = useProfile();
  if (state.status !== 'failed') return null;
  return <p role="alert" className="card panel-card">Your business details didn’t load, so they aren’t on this invoice yet.{' '}
    <button type="button" className="link-button" onClick={retry}>Load them again</button></p>;
}
