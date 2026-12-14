import {useWorkspaceData} from './workspace';

/**
 * Whether this account's plan unlocks premium invoice designs. The Vayad service is the authority
 * (`VerifiedPrincipal.premium`) and reports it as `premium_designs` in capabilities. No account has a plan
 * until billing exists, so this is false today; the service also refuses premium designs on save and PDF.
 */
export function usePremiumDesigns(): boolean {
  const {capabilities} = useWorkspaceData();
  return capabilities?.premium_designs === true;
}
