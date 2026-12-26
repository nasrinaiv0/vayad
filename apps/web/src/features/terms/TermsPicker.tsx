import {useState} from 'react';
import {ChevronRight, LockKeyhole} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {usePremiumDesigns} from '../../lib/entitlement';
import {navigate} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {TERMS} from './terms';
import {TermsOptions} from './TermsOptions';
import {useTermsWriter} from './useTermsWriter';
import {WriteTerms} from './WriteTerms';

export interface TermsPickerProps {
  open: boolean; onClose: () => void;
  /** The terms in use now, so the matching option is marked. */
  value: string;
  /** The owner pressed "Use this". The text is at most 1000 characters. */
  onUse: (text: string) => void;
  /** Where a free account goes for Premium. The plans page, unless the host has to close something first. */
  onUnlock?: () => void;
}

/** Ready-made terms and policies for everyone, and wording written by Aries for Premium. General wording, not legal advice. */
export function TermsPicker({open, onClose, value, onUse, onUnlock = () => navigate({view: 'premium'})}: TermsPickerProps) {
  const {owner, capabilities} = useWorkspaceData();
  const premium = usePremiumDesigns();
  const [writing, setWriting] = useState(false);
  const writer = useTermsWriter(owner);
  const leave = () => { writer.toChoices(); setWriting(false); };
  const close = () => { leave(); onClose(); };
  const use = (text: string) => { onUse(text); close(); };
  const mayWrite = owner !== null && capabilities?.ai_assistant === true;
  const start = writing && writer.step.name === 'choose' && <button type="button" className="button primary block" disabled={writer.nothing} onClick={writer.start}>Write my terms</button>;

  return <Dialog open={open} onClose={close} title={writing ? 'Write mine with Aries' : 'Terms & policies'} footer={start}
    {...(writing ? {onBack: writer.step.name === 'choose' ? leave : writer.toChoices} : {description: 'General wording, not legal advice. You can edit it after you add it.'})}>
    {writing && owner ? <WriteTerms owner={owner} writer={writer} value={value} onUse={use}/> : <>
      {mayWrite && <button type="button" className="terms-write" onClick={() => { if (premium) setWriting(true); else { close(); onUnlock(); } }}>
        <AriesGlyph size={24}/><span><strong>Write mine with Aries</strong><small>{premium ? 'Three quick choices' : 'Part of Premium'}</small></span>
        <Icon as={premium ? ChevronRight : LockKeyhole} size={18}/></button>}
      <TermsOptions options={TERMS} value={value} onUse={use}/>
    </>}
  </Dialog>;
}
