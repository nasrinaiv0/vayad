import {useWorkspaceData} from './workspace';
import {fixtureWorkspace} from '../utils/supabase/client';

/** Current monthly and annual plans have the same access. A preview choice is never a grant. */
export function usePremiumDesigns(): boolean {
  return useWorkspaceData().capabilities?.premium_designs === true;
}

export function useSubscription(): boolean {
  const entitled = usePremiumDesigns();
  // The isolated fixture server exercises legacy workspace screens without customer credentials.
  return entitled || fixtureWorkspace;
}

/** Help, reports and service status answer everyone, and payment methods say what Premium adds. */
const paidSettings = new Set([
  'routines','automation','automation-history','recurring','history','reminders','ai','ai-share','business','design',
  'sync','backup','connected','email-gmail','email-outlook','branding',
  'email-notify','archive',
]);
export const requiresSubscription = (panel:string|null) => panel !== null && paidSettings.has(panel);
