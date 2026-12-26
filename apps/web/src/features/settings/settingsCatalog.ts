import {
  Archive, Bell, Building, CalendarClock, Database, FilePen, FileText, Globe, History, KeyRound, LifeBuoy, LogOut, Mail,
  MessageCircle, MessagesSquare, Palette, QrCode, Repeat, ScrollText, Shield, ShieldCheck, Smartphone, UserRound, Users, UserX, Workflow,
} from 'lucide-react';
import type {IconType} from '../../components/ui/primitives';
import {requiresSubscription} from '../../lib/entitlement';

export type RowKind =
  | {type: 'panel'; panel: PanelId}
  | {type: 'link'; to: 'automation' | 'welcome'}
  | {type: 'log-out'};

export type PanelId = 'routines' | 'profile' | 'plan' | 'connected' | 'export' | 'theme' | 'glass' | 'motion' | 'text' | 'currency' | 'numbering' |
  'tax' | 'terms' | 'corners' | 'automation' | 'automation-history' | 'status' | 'report' | 'storage' | 'clear' | 'licenses' | 'sync' |
  'business' | 'range' | 'offline' | 'privacy' | 'backup' | 'ai' | 'region' | 'language' | 'layout' | 'branding' | 'sessions' |
  'delete' | 'terms-of-service' | 'privacy-policy' | 'retention' | 'contact' | 'methods' | 'template' | 'recurring' | 'mfa' |
  'email-gmail' | 'email-outlook' | 'appearance' | 'language-region' | 'invoice-defaults' | 'notifications' | 'data' | 'help-about' | 'console' |
  'help' | 'terms-policies' | 'message-apps';

export interface SettingRow {
  id: string;
  label: string;
  /** One short line under the label: what the page is for. The index shows the current value instead where there is one. */
  sub: string;
  icon: IconType;
  kind: RowKind;
  danger?: boolean;
  /** Everyday words people type when they look for this. */
  keywords?: string;
  /** Opened from another settings page. Search finds it; the index does not list it. */
  nested?: boolean;
}
export interface SettingSection { title: string; rows: readonly SettingRow[] }

export const SETTINGS: readonly SettingSection[] = [
  {title: 'Account', rows: [
    {id: 'profile', label: 'Profile & plan', sub: 'Name, email and plan', icon: UserRound, kind: {type: 'panel', panel: 'profile'},
      keywords: 'display name email address account premium free upgrade subscription billing price cost'},
    {id: 'business', nested: true, label: 'Shared business workspace', sub: 'Defaults for a business you share', icon: Users, kind: {type: 'panel', panel: 'business'},
      keywords: 'team members owner admin time zone'},
    {id: 'log-out', label: 'Log out', sub: 'Invoices and contacts leave this device', icon: LogOut, kind: {type: 'log-out'},
      keywords: 'sign out signout logout leave switch account'},
  ]},
  {title: 'Invoicing', rows: [
    {id: 'design', label: 'Business details & invoice design', sub: 'Logo, contact details and look', icon: Building, kind: {type: 'link', to: 'welcome'},
      keywords: 'company address phone website tax number vat tin logo brand colours colors template setup'},
    {id: 'methods', label: 'Payment methods', sub: 'How clients pay you', icon: QrCode, kind: {type: 'panel', panel: 'methods'},
      keywords: 'qr code scan bank account number wallet gcash maya paypal get paid money transfer'},
    {id: 'terms-policies', label: 'Terms & policies', sub: 'Wording printed on your invoices', icon: FilePen, kind: {type: 'panel', panel: 'terms-policies'},
      keywords: 'refund cancellation late fee deposit conditions notes warranty delivery'},
    {id: 'invoice-defaults', label: 'Invoice defaults', sub: 'Title, due date and sender', icon: FileText, kind: {type: 'panel', panel: 'invoice-defaults'},
      keywords: 'sender template title heading tax invoice billing statement numbering tax discounts payment terms due net days branding logo outstanding date range vat rounding'},
    {id: 'connected', label: 'Connected accounts', sub: 'The mailbox you send from', icon: Mail, kind: {type: 'panel', panel: 'connected'},
      keywords: 'email mailbox gmail outlook microsoft yahoo icloud smtp connect disconnect send invoices integrations permissions'},
    {id: 'message-apps', label: 'Message apps', sub: 'Telegram, WhatsApp, LINE and SMS', icon: MessagesSquare, kind: {type: 'panel', panel: 'message-apps'},
      keywords: 'automatic reminders send for me bot token chat text message sender name semaphore twilio meta connect disconnect'},
    {id: 'routines', label: 'Automation & AI', sub: 'Schedules, reminders and Aries', icon: Workflow, kind: {type: 'panel', panel: 'routines'},
      keywords: 'automatic assistant chat consent data sharing privacy aries artificial intelligence'},
    {id: 'recurring', nested: true, label: 'Recurring invoices', sub: 'Invoices that repeat on a schedule', icon: Repeat, kind: {type: 'panel', panel: 'recurring'},
      keywords: 'repeat repeating monthly weekly daily subscription schedule'},
    {id: 'automation', nested: true, label: 'Automated reminders', sub: 'Plan a follow-up and see it first', icon: CalendarClock, kind: {type: 'link', to: 'automation'},
      keywords: 'schedule rules if else follow up due date late unpaid whatsapp sms viber telegram'},
    {id: 'history', nested: true, label: 'Automation history', sub: 'What your schedules made', icon: History, kind: {type: 'panel', panel: 'automation-history'},
      keywords: 'activity log runs'},
  ]},
  {title: 'Preferences', rows: [
    {id: 'appearance', label: 'Appearance', sub: 'Theme, text and motion', icon: Palette, kind: {type: 'panel', panel: 'appearance'},
      keywords: 'theme dark light night mode local weather location background liquid glass transparency blur corners squircle rounded text size bigger larger font typeface density compact layout motion animation sound mute noise reduce accessibility introduction film video'},
    {id: 'language-region', label: 'Language & region', sub: 'Country, currency and dates', icon: Globe, kind: {type: 'panel', panel: 'language-region'},
      keywords: 'country currency money date format number format locale formatting translate english'},
    {id: 'notifications', label: 'Notifications', sub: 'Alerts inside Vayad', icon: Bell, kind: {type: 'panel', panel: 'notifications'},
      keywords: 'alerts follow-ups push email in-app bell overdue due soon remind'},
  ]},
  {title: 'Sign-in & privacy', rows: [
    {id: 'mfa', label: 'Two-factor authentication', sub: 'A second step at sign-in', icon: KeyRound, kind: {type: 'panel', panel: 'mfa'},
      keywords: '2fa mfa 2-step two-step authenticator app code password security protect hacked'},
    {id: 'sessions', label: 'Signed-in devices', sub: 'Sign out everywhere else', icon: Smartphone, kind: {type: 'panel', panel: 'sessions'},
      keywords: 'active sessions devices browsers lost stolen phone sign out other log out all'},
    {id: 'privacy', label: 'Privacy & security', sub: 'Copy, correct or erase your data', icon: ShieldCheck, kind: {type: 'panel', panel: 'privacy'},
      keywords: 'personal data permissions requests gdpr ccpa rights access export download correction rectify erasure block passcode'},
  ]},
  {title: 'Data & cloud', rows: [
    {id: 'data', label: 'Data & storage', sub: 'Copies, backup and this device', icon: Database, kind: {type: 'panel', panel: 'data'},
      keywords: 'sync synchronise cloud offline backup restore import export download save copy file storage space clear erase records reset preferences device data'},
    {id: 'delete', label: 'Delete account', sub: 'Ask us to erase your account', icon: UserX, kind: {type: 'panel', panel: 'delete'}, danger: true,
      keywords: 'remove close cancel erase permanently account deletion quit'},
  ]},
  {title: 'Help & legal', rows: [
    {id: 'help', label: 'Help Center', sub: 'Quick answers by topic', icon: LifeBuoy, kind: {type: 'panel', panel: 'help'},
      keywords: 'how to questions faq guide support tutorial learn'},
    {id: 'help-about', label: 'Support & about', sub: 'Write to us or report a problem', icon: MessageCircle, kind: {type: 'panel', panel: 'help-about'},
      keywords: 'contact email us person human bug something is broken error crash not working problem feedback complaint diagnostics service status version licence license acknowledgments credits open source'},
    {id: 'terms-of-service', label: 'Terms of Service', sub: 'The rules for using Vayad', icon: ScrollText, kind: {type: 'panel', panel: 'terms-of-service'},
      keywords: 'agreement conditions legal age'},
    {id: 'privacy-policy', label: 'Privacy Policy', sub: 'What we collect and why', icon: Shield, kind: {type: 'panel', panel: 'privacy-policy'},
      keywords: 'personal data legal cookies gdpr'},
    {id: 'retention', label: 'Data retention policy', sub: 'How long records are kept', icon: Archive, kind: {type: 'panel', panel: 'retention'},
      keywords: 'keep delete legal backups'},
  ]},
];

/** Pages that were merged into a parent. Old links still work and land on the matching block. */
export const PANEL_ALIAS: Partial<Record<PanelId, {panel: PanelId; anchor: string}>> = {
  plan: {panel: 'profile', anchor: 'plan'},
  ai: {panel: 'routines', anchor: 'ai'},
  theme: {panel: 'appearance', anchor: 'theme'}, glass: {panel: 'appearance', anchor: 'glass'}, motion: {panel: 'appearance', anchor: 'motion'},
  text: {panel: 'appearance', anchor: 'text'}, corners: {panel: 'appearance', anchor: 'corners'}, layout: {panel: 'appearance', anchor: 'density'},
  region: {panel: 'language-region', anchor: 'region'}, language: {panel: 'language-region', anchor: 'language'}, currency: {panel: 'language-region', anchor: 'currency'},
  template: {panel: 'invoice-defaults', anchor: 'template'}, terms: {panel: 'invoice-defaults', anchor: 'terms'}, numbering: {panel: 'invoice-defaults', anchor: 'tax'},
  tax: {panel: 'invoice-defaults', anchor: 'tax'}, branding: {panel: 'invoice-defaults', anchor: 'branding'},
  range: {panel: 'invoice-defaults', anchor: 'range'},
  export: {panel: 'data', anchor: 'export'}, backup: {panel: 'data', anchor: 'backup'}, sync: {panel: 'data', anchor: 'sync'},
  offline: {panel: 'data', anchor: 'storage'}, storage: {panel: 'data', anchor: 'storage'}, clear: {panel: 'data', anchor: 'clear'},
  contact: {panel: 'help-about', anchor: 'contact'}, report: {panel: 'help-about', anchor: 'report'}, status: {panel: 'help-about', anchor: 'status'},
  licenses: {panel: 'help-about', anchor: 'licenses'},
};

export const PANEL_TITLE: Record<PanelId, string> = {
  routines: 'Automation & AI', profile: 'Profile & plan', plan: 'Plan & usage', connected: 'Connected accounts', export: 'Export a copy', theme: 'Theme', glass: 'Liquid Glass', motion: 'Motion & sound',
  text: 'Text size & font', corners: 'Corner style', currency: 'Home currency', numbering: 'Invoice numbering', tax: 'Tax & discounts', terms: 'Payment terms',
  automation: 'Automated reminders', 'automation-history': 'Automation history', status: 'Service status', report: 'Report a problem',
  storage: 'Storage on this device', clear: 'Clear records', licenses: 'Licenses & acknowledgments', sync: 'Cloud sync',
  business: 'Shared business workspace', range: 'Default date range', offline: 'Offline access', privacy: 'Privacy & security',
  backup: 'Backup & restore', ai: 'Aries',
  region: 'Country or region', language: 'Language', layout: 'Display & layout', branding: 'Branding & logo', sessions: 'Signed-in devices',
  delete: 'Delete account', 'terms-of-service': 'Terms of Service', 'privacy-policy': 'Privacy Policy', retention: 'Data retention policy',
  contact: 'Contact support', methods: 'Payment methods', template: 'Default invoice template', recurring: 'Recurring invoices',
  mfa: 'Two-factor authentication', 'email-gmail': 'Gmail', 'email-outlook': 'Outlook',
  appearance: 'Appearance', 'language-region': 'Language & region', 'invoice-defaults': 'Invoice defaults', notifications: 'Notifications',
  data: 'Data & storage', 'help-about': 'Support & about', console: 'Owner console', help: 'Help Center', 'terms-policies': 'Terms & policies',
  'message-apps': 'Message apps',
};

/** Pages opened from another settings page go back there, not to the Settings index. */
export const PANEL_PARENT: Partial<Record<PanelId, PanelId>> = {
  'email-gmail': 'connected', 'email-outlook': 'connected', business: 'profile',
  recurring: 'routines', automation: 'routines', 'automation-history': 'routines',
};

export function isPanel(value: string | null): value is PanelId {
  return value !== null && Object.hasOwn(PANEL_TITLE, value);
}

/** Whether a page, block or row is part of Premium. */
export const needsPlan = (id: string | null) => id === 'terms-policies' || requiresSubscription(id);
