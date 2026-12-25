import {usePremiumDesigns} from '../../lib/entitlement';
import {useProfile} from '../../lib/profile';
import {fitsWithLogo} from './background';
import type {TemplateSpec} from './spec';

export type Applied = {status: 'applied'; message: string} | {status: 'refused'; message: string} | {status: 'needs-setup'};

/** Makes a design the account's invoice design. Only a plan that includes premium designs can. Null is Standard. */
export function useApplyDesign(): (design: TemplateSpec | null, background?: string) => Promise<Applied> {
  const premium = usePremiumDesigns();
  const {state, save} = useProfile();
  return async (design, background = '') => {
    if (design && !premium) return {status: 'refused', message: 'This design unlocks with Premium.'};
    if (state.status !== 'ready' || !state.profile) return {status: 'needs-setup'};
    if (!fitsWithLogo(background, state.profile.logo)) {
      return {status: 'refused', message: 'Your logo is too detailed to use with a background. Remove the background or choose a simpler logo.'};
    }
    const result = await save({...state.profile, design, background});
    const name = design?.name ?? 'Standard';
    return {status: 'applied', message: result === 'saved' ? `${name} is now your invoice design` : `${name} saved on this device`};
  };
}
