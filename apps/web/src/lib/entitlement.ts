import {useWorkspaceData} from './workspace';

/**
 * Whether this account's plan unlocks premium invoice designs. The Vayad service is the authority
 * (`VerifiedPrincipal.premium`); it reports `premium_designs` in capabilities once plans are on sale
 * (Codex CX30). Until then no account is premium, which is also what the service enforces today.
 */
export function usePremiumDesigns(): boolean {
  const {capabilities} = useWorkspaceData();
  return !!capabilities && 'premium_designs' in capabilities && capabilities.premium_designs === true;
}
