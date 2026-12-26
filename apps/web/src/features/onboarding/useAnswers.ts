import {useEffect, useState} from 'react';
import {isObject} from '../../lib/api';
import {changedFields, emptyProfile, parseProfile, type BusinessProfile, type UseType} from '../../lib/profile';
import {useUnsaved} from '../../lib/unsaved';

/** Only what differs from the saved details, so an old answer never undoes something newer. */
interface Answers { use: UseType | null; changes: Partial<BusinessProfile> }
const parseAnswers = (value: unknown): Answers | null => isObject(value) && isObject(value.changes)
  ? {use: value.use === 'business' || value.use === 'personal' ? value.use : null, changes: value.changes} : null;

/** The details being filled in. They stay on this device until the setup is finished or skipped. */
export function useAnswers(existing: BusinessProfile | null, email: string) {
  const {kept, keep, forget} = useUnsaved('setup', parseAnswers);
  /** What the account had when the setup opened, or null the first time. */
  const [saved] = useState(existing);
  const [before] = useState<BusinessProfile>(() => existing ?? {...emptyProfile('business'), email});
  const [start] = useState(() => ({use: kept?.use ?? existing?.use ?? null, profile: parseProfile({...before, ...kept?.changes}) ?? before}));
  const [use, setUse] = useState(start.use);
  const [profile, setProfile] = useState(start.profile);
  useEffect(() => {
    if (profile !== start.profile || use !== start.use) keep({use, changes: changedFields(before, profile)});
  }, [profile, use, start, before, keep]);
  return {saved, use, setUse, profile, setProfile, forget};
}
