import {useToast} from '../../components/ui/Toast';
import {useDraft} from '../../lib/draft';
import {usePremiumDesigns, useSubscription} from '../../lib/entitlement';
import {useProfile} from '../../lib/profile';
import {navigate} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {startingFields} from '../invoices/startingFields';

/** The terms of the open invoice, and a way to change them, which opens the editor where they can be edited further. */
export function useInvoiceTerms(): readonly [string, (text: string) => void] {
  const {draft, update, draftSender, draftLogo, invoiceTitle} = useDraft();
  const {state} = useProfile();
  const {state: sample} = useWorkspaceData();
  const premium = usePremiumDesigns();
  const paid = useSubscription();
  const toast = useToast();
  return [draft.snapshot?.policies ?? '', text => {
    const own = paid && sample.status !== 'ready'; // the sample workspace never shows the person's own details
    const profile = own && state.status === 'ready' ? state.profile : null;
    const fields = draft.snapshot ?? startingFields({profile, sellerName: sample.status === 'ready' ? sample.data.workspace_name : draftSender,
      premium, title: invoiceTitle, logo: own ? profile?.logo || draftLogo || null : null});
    update({snapshot: {...fields, policies: text}});
    navigate({view: 'invoice-editor'});
    toast('Added to your open invoice');
  }];
}
