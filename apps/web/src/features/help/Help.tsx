import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {useState} from 'react';
import {BookOpen, ChevronRight, FileText, Headphones, LayoutGrid, Repeat, ShieldCheck, Users, Wallet} from 'lucide-react';
import {Badge, Icon, PageHeader, SearchField, type IconType} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';

interface Topic { id: string; title: string; icon: IconType; articles: ReadonlyArray<[string, string]> }

const TOPICS: readonly Topic[] = [
  {id: 'start', title: 'Getting started', icon: BookOpen, articles: [
    ['What can I do today?', 'Create itemised draft estimates with server-calculated totals, preview invoice templates, keep a private client list and preview automated reminders.'],
    ['Is my data private?', 'Saved drafts and clients are stored in your private workspace and protected by row-level security. Sample data shown in the app is fictional.']]},
  {id: 'invoices', title: 'Creating invoices', icon: FileText, articles: [
    ['How are totals calculated?', 'The Vayad service calculates every line, discount and tax with exact decimal arithmetic and rounds half-up per currency. The app never does its own maths.'],
    ['Why can’t I issue a numbered invoice?', 'Issuing official invoices needs regional tax review first. Until then, drafts stay estimates with no payment obligation.']]},
  {id: 'templates', title: 'Using templates', icon: LayoutGrid, articles: [
    ['Which templates are free?', 'Sign in to use any of ten free designs for an invoice. You can also download a sample or preview premium designs.']]},
  {id: 'payments', title: 'Payments', icon: Wallet, articles: [
    ['When is an invoice marked paid?', 'Only when the payment provider verifies it, or when you record a payment yourself. Screenshots, redirects or emails never count as proof.'],
    ['What about partial payments?', 'Partial payments reduce the balance; reminders then mention the remaining amount.']]},
  {id: 'clients', title: 'Managing clients', icon: Users, articles: [
    ['How do I add a client?', 'Sign in, open Clients and choose Add client. Only you can see your clients.']]},
  {id: 'automation', title: 'AI & automation', icon: AriesGlyph, articles: [
    ['How do reminders work?', 'You choose when each email goes out (for example 3 days before the due date at 9:00) and what happens if the client has or hasn’t paid. Reminders stop when payment is verified.'],
    ['Does the assistant use AI?', 'Not yet. The assistant reads simple requests offline and always asks you to review before anything changes.']]},
  {id: 'security', title: 'Account security', icon: ShieldCheck, articles: [
    ['Which sign-in methods are supported?', 'Email and password today. Two-factor authentication is planned.']]},
  {id: 'sync', title: 'Sync & backup', icon: Repeat, articles: [
    ['What is stored on my device?', 'Only your display preferences and the draft you are editing. You can clear them in Settings.']]},
];

export function Help({onOpen}: {onOpen: (route: Route) => void}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const term = query.trim().toLocaleLowerCase();
  const results = term ? TOPICS.flatMap(t => t.articles.filter(([q, a]) => (t.title + q + a).toLocaleLowerCase().includes(term)).map(a => ({topic: t, article: a}))) : [];
  const topic = TOPICS.find(t => t.id === open);
  return <section className="help" aria-labelledby="help-title">
    <PageHeader title="Help Center" subtitle="Find answers, tutorials and support"/>
    <h2 id="help-title" className="visually-hidden">How can we help?</h2>
    <SearchField label="Search help articles" value={query} onChange={setQuery} placeholder="Search help articles…"/>
    {term ? <div className="card list-card" role="region" aria-live="polite" aria-label="Search results">
      {results.length ? <dl className="articles">{results.map(({topic: t, article: [q, a]}) => <div key={q}><dt>{q}</dt><dd>{a}<small>{t.title}</small></dd></div>)}</dl>
        : <p className="muted-note">No articles match “{query}”.</p>}
    </div> : topic ? <div className="card list-card">
      <button type="button" className="link-button" onClick={() => setOpen(null)}>← All topics</button>
      <h3 className="block-title">{topic.title}</h3>
      <dl className="articles">{topic.articles.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
    </div> : <ul className="topic-grid">{TOPICS.map(t => <li key={t.id}><button type="button" className="card topic" onClick={() => setOpen(t.id)}>
      <Icon as={t.icon} size={22}/><span>{t.title}</span>
    </button></li>)}</ul>}
    <div className="card contact-row" aria-disabled="true">
      <Icon as={Headphones} size={22}/>
      <span className="row-main"><strong>Contact support</strong><small>Submit and track support requests</small></span>
      <Badge>Soon</Badge>
    </div>
    <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'report'})}>Report a problem <Icon as={ChevronRight} size={16}/></button>
  </section>;
}
