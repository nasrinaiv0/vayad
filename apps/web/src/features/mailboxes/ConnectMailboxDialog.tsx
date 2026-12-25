import {useId, useState, type FormEvent} from 'react';
import {EyeOff, Mail, Send, Unplug} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, Segmented} from '../../components/ui/primitives';
import {isAddress} from '../../lib/emailAddress';
import {CHANNELS, ChannelMark} from '../intro/channels';
import {PERSONAL, rememberPending} from '../mail/mailReturn';
import {
  authorizeMailbox, connectPassword, HOST, MAILBOX_NAME, mailboxError, usesSignIn,
  type Mailbox, type MailboxList, type MailboxProvider, type OAuthProvider, type PasswordProvider,
} from './mailboxApi';

export function MailboxMark({provider}: {provider: MailboxProvider}) {
  const channel = CHANNELS.find(item => item.id === provider);
  return <span className="grouped-icon mail-mark mail-tile" aria-hidden="true">{channel ? <ChannelMark channel={channel} size={22}/> : <Icon as={Mail} size={20}/>}</span>;
}

type Step = {at: 'choose'} | {at: 'sign-in'; provider: OAuthProvider} | {at: 'password'; provider: PasswordProvider; address: string};
const stepFor = (provider: MailboxProvider, address = ''): Step =>
  usesSignIn(provider) ? {at: 'sign-in', provider} : {at: 'password', provider, address};

const WAY: Record<MailboxProvider, string> = {
  gmail: 'Sign in with Google', outlook: 'Sign in with Microsoft', yahoo: 'App password', icloud: 'App-specific password', other: 'Any address, with its mail server',
};

/** Choose a provider, then connect it: one sheet, one action at a time. `again` reconnects a mailbox that stopped working. */
export function ConnectMailboxDialog({owner, providers, again, start, onBack, onClose, onConnected}: {
  owner: string; providers: MailboxList['providers']; again?: Mailbox | undefined; start?: MailboxProvider | undefined;
  /** Where a sheet that opened this one goes back to. */
  onBack?: (() => void) | undefined; onClose: () => void; onConnected: (box: Mailbox) => void;
}) {
  const [step, setStep] = useState<Step>(() => again ? stepFor(again.provider, again.address) : start ? stepFor(start) : {at: 'choose'});
  const back = onBack ?? (again || start ? undefined : () => setStep({at: 'choose'}));
  if (step.at === 'sign-in') return <SignInStep owner={owner} provider={step.provider} onBack={back} onClose={onClose}/>;
  if (step.at === 'password') return <PasswordStep owner={owner} provider={step.provider} initial={step.address} onBack={back} onClose={onClose} onConnected={onConnected}/>;
  return <Dialog open size="sm" title="Connect a mailbox" description="Your clients get invoices from your own address." onClose={onClose}>
    <ul className="card grouped mail-list">{providers.map(({id, available}) => <li key={id} className="grouped-row-wrap">
      <button type="button" className="grouped-row" disabled={!available} onClick={() => setStep(stepFor(id))}>
        <MailboxMark provider={id}/><span className="grouped-label">{MAILBOX_NAME[id]}<small>{available ? WAY[id] : 'Not available yet'}</small></span>
      </button></li>)}</ul>
  </Dialog>;
}

function SignInStep({owner, provider, onBack, onClose}: {owner: string; provider: OAuthProvider; onBack: (() => void) | undefined; onClose: () => void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const company = provider === 'gmail' ? 'Google' : 'Microsoft';

  async function proceed() {
    setBusy(true);
    setError('');
    try {
      const {authorization_url: url} = await authorizeMailbox(owner, provider, new AbortController().signal);
      if (rememberPending(provider, PERSONAL, owner)) { window.location.assign(url); return; }
      setError('This browser blocked temporary storage, so Vayad can’t finish connecting. Allow site storage and try again.');
    } catch (caught) { setError(mailboxError(caught)); }
    setBusy(false);
  }

  return <Dialog open size="sm" title={'Connect ' + MAILBOX_NAME[provider]} busy={busy} onBack={onBack} onClose={onClose}
    description={`You’ll sign in on ${company}’s page, then come back here.`}
    footer={<button type="button" className="button primary block" data-autofocus disabled={busy} onClick={() => void proceed()}>{busy ? 'Opening…' : 'Continue to ' + company}</button>}>
    <ul className="mail-promises">
      <li><Icon as={Send} size={17}/><span>Vayad sends an email only when you press Send.</span></li>
      <li><Icon as={EyeOff} size={17}/><span>This connection can’t read, search or delete your mail.</span></li>
      <li><Icon as={Unplug} size={17}/><span>Disconnect here at any time.</span></li>
    </ul>
    {error && <p className="mail-error" role="alert">{error}</p>}
  </Dialog>;
}

const HELP: Record<PasswordProvider, string> = {
  yahoo: 'In your Yahoo account, open Account info, then Account security, and create an app password.',
  icloud: 'At account.apple.com, open Sign-In and Security, then App-Specific Passwords. Two-factor authentication must be on.',
  other: 'Use an app password if your provider offers one. Your provider’s help pages list its outgoing (SMTP) server.',
};
const PORTS = [{value: '465', label: '465'}, {value: '587', label: '587'}] as const;
type Problem = {field: 'address' | 'password' | 'host' | 'form'; text: string};

function PasswordStep({owner, provider, initial, onBack, onClose, onConnected}: {
  owner: string; provider: PasswordProvider; initial: string; onBack: (() => void) | undefined; onClose: () => void; onConnected: (box: Mailbox) => void;
}) {
  const id = useId();
  const [address, setAddress] = useState(initial);
  const [password, setPassword] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState<'465' | '587'>('465');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const other = provider === 'other';

  function check(): Problem | null {
    if (!isAddress(address.trim())) return {field: 'address', text: 'Enter your email address, such as you@example.com.'};
    if (!/^[ -~]{1,256}$/.test(password) || !password.trim()) return {field: 'password', text: 'Enter the password.'};
    if (other && !HOST.test(host.trim().toLowerCase())) return {field: 'host', text: 'Enter the server’s name, such as smtp.example.com.'};
    return null;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = check();
    setProblem(found);
    if (found || busy) return;
    setBusy(true);
    try {
      onConnected(await connectPassword(owner, {provider, address: address.trim(), password,
        ...(other ? {server: {host: host.trim().toLowerCase(), port: Number(port)}} : {})}));
    } catch (error) {
      setPassword('');
      setProblem({field: 'form', text: mailboxError(error)});
      setBusy(false);
    }
  }
  const described = (field: Problem['field']) => problem?.field === field ? {'aria-invalid': true, 'aria-describedby': id + 'problem'} : {};
  const note = (field: Problem['field']) => problem?.field === field && <p id={id + 'problem'} role="alert" className="field-error">{problem.text}</p>;

  return <Dialog open size="sm" title={other ? 'Connect another mailbox' : 'Connect ' + MAILBOX_NAME[provider]} busy={busy} onBack={onBack} onClose={onClose}
    footer={<>
      {problem?.field === 'form' && <p role="alert" className="inline-error">{problem.text}</p>}
      <button type="submit" form={id} className="button primary block" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</button></>}>
    <form id={id} className="form-stack" onSubmit={event => void submit(event)} noValidate autoComplete="off">
      <label className="field"><span className="field-label">Email address</span>
        <input type="email" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={254} data-autofocus value={address} readOnly={busy}
          {...described('address')} onChange={event => setAddress(event.target.value)}/></label>
      {note('address')}
      <label className="field"><span className="field-label">{other ? 'Password or app password' : 'App password'}</span>
        <input type="password" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={256} value={password} readOnly={busy}
          {...described('password')} onChange={event => setPassword(event.target.value)}/></label>
      {note('password')}
      {other && <>
        <label className="field"><span className="field-label">Outgoing mail server</span>
          <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={253} placeholder="smtp.example.com" value={host} readOnly={busy}
            {...described('host')} onChange={event => setHost(event.target.value)}/></label>
        {note('host')}
        <div className="field"><span className="field-label">Port</span><Segmented label="Port" options={PORTS} value={port} disabled={busy} onChange={setPort}/></div>
      </>}
      <p className="fine-print">{HELP[provider]}</p>
      <p className="mailbox-warning">This password can usually read your mail as well as send it. Vayad encrypts it, uses it only to send unless you turn on follow-ups, and deletes it when you disconnect.</p>
    </form>
  </Dialog>;
}
