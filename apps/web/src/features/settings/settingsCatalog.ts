import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {
  Bell, Building, ChartLine, Cloud, Database, FileText, Grid2X2, Globe, Gauge, KeyRound, LifeBuoy,
  MessageCircle, Palette, Repeat, ScrollText, Shield, ShieldCheck, Smartphone, User, UserX, Workflow,
} from 'lucide-react';
import type {IconType} from '../../components/ui/primitives';

export type RowKind =
  | {type: 'panel'; panel: PanelId}
  | {type: 'link'; to: 'help' | 'templates' | 'welcome'};

export type PanelId = 'routines' | 'profile' | 'plan' | 'connected' | 'export' | 'theme' | 'glass' | 'motion' | 'text' | 'currency' | 'numbering' |
  'tax' | 'terms' | 'corners' | 'automation' | 'automation-history' | 'status' | 'report' | 'storage' | 'clear' | 'licenses' | 'sync' |
  'business' | 'range' | 'offline' | 'privacy' | 'backup' | 'ai' | 'region' | 'language' | 'layout' | 'branding' | 'sessions' |
  'delete' | 'terms-of-service' | 'privacy-policy' | 'retention' | 'contact' | 'methods' | 'template' | 'recurring' | 'mfa' |
  'email-gmail' | 'email-outlook' | 'appearance' | 'language-region' | 'invoice-defaults' | 'notifications' | 'data' | 'help-about';

export interface SettingRow { id: string; label: string; icon: IconType; kind: RowKind; danger?: boolean; keywords?: string; nested?: boolean }
export interface SettingSection { title: string; rows: SettingRow[] }

// Keep nested pages discoverable in both search surfaces. Only the index is condensed.
const localPanels = new Set(['appearance','language-region','invoice-defaults','privacy','data','help-about',
  'terms-of-service','privacy-policy','retention']);
export const availableLocally = (panel: string) => localPanels.has(panel);
export const policies = ['terms-of-service','privacy-policy','retention'] as const;

export const SETTINGS: readonly SettingSection[] = [
  {title: 'Workspace', rows: [
    {id: 'profile', label: 'Profile & plan', icon: User, kind: {type: 'panel', panel: 'profile'}},
    {id: 'business', nested: true, label: 'Business profiles', icon: Building, kind: {type: 'panel', panel: 'business'}},
    {id: 'design', label: 'Business details & invoice design', icon: Palette, kind: {type: 'link', to: 'welcome'}, keywords: 'logo brand onboarding premium template'},
    {id: 'plan', nested: true, label: 'Plan & Usage', icon: Gauge, kind: {type: 'panel', panel: 'plan'}, keywords: 'subscription billing premium'},
    {id: 'connected', label: 'Connected Accounts', icon: Grid2X2, kind: {type: 'panel', panel: 'connected'}, keywords: 'email gmail outlook payment methods paymongo maya integrations permissions'},
  ]},
  {title: 'Preferences', rows: [
    {id: 'appearance', label: 'Appearance', icon: Palette, kind: {type: 'panel', panel: 'appearance'},
      keywords: 'theme dark light mode local weather location background liquid glass transparency blur corners squircle rounded text size font typeface density compact layout motion animation sound reduce motion accessibility'},
    {id: 'language-region', label: 'Language & region', icon: Globe, kind: {type: 'panel', panel: 'language-region'},
      keywords: 'country currency date format number format locale formatting'},
    {id: 'notifications', label: 'Notifications', icon: Bell, kind: {type: 'panel', panel: 'notifications'},
      keywords: 'alerts follow-ups push email in-app'},
  ]},
  {title: 'Invoicing', rows: [
    {id: 'invoice-defaults', label: 'Invoice defaults', icon: FileText, kind: {type: 'panel', panel: 'invoice-defaults'},
      keywords: 'sender template numbering tax discounts payment terms due net days branding logo outstanding date range vat bir'},
    {id: 'routines', label: 'Automation & AI', icon: Workflow, kind: {type: 'panel', panel: 'routines'}},
    {id: 'recurring', nested: true, label: 'Recurring invoices', icon: Repeat, kind: {type: 'panel', panel: 'recurring'}},
    {id: 'automation', nested: true, label: 'Automated reminders', icon: Workflow, kind: {type: 'panel', panel: 'automation'}, keywords: 'schedule rules if else follow up due date'},
    {id: 'history', nested: true, label: 'Automation history', icon: ChartLine, kind: {type: 'panel', panel: 'automation-history'}},
    {id: 'ai', nested: true, label: 'AI preferences', icon: AriesGlyph, kind: {type: 'panel', panel: 'ai'}, keywords: 'consent data sharing privacy aries'},
  ]},
  {title: 'Privacy & help', rows: [
    {id: 'privacy', label: 'Privacy & security', icon: ShieldCheck, kind: {type: 'panel', panel: 'privacy'}, keywords: 'data permissions requests app lock biometric face id fingerprint'},
    {id: 'mfa', nested: true, label: 'Two-factor authentication', icon: KeyRound, kind: {type: 'panel', panel: 'mfa'}},
    {id: 'sessions', nested: true, label: 'Active sessions', icon: Smartphone, kind: {type: 'panel', panel: 'sessions'}, keywords: 'devices sign out'},
    {id: 'delete', nested: true, label: 'Delete Account', icon: UserX, kind: {type: 'panel', panel: 'delete'}, danger: true},
    {id: 'data', label: 'Data & storage', icon: Database, kind: {type: 'panel', panel: 'data'},
      keywords: 'sync cloud offline backup restore import export storage clear records reset preferences device data'},
    {id: 'help', nested: true, label: 'Help Center', icon: LifeBuoy, kind: {type: 'link', to: 'help'}},
    {id: 'help-about', label: 'Support & about', icon: MessageCircle, kind: {type: 'panel', panel: 'help-about'},
      keywords: 'contact support report a problem diagnostics service status version licenses acknowledgments'},
    {id: 'terms-of-service', nested: true, label: 'Terms of Service', icon: ScrollText, kind: {type: 'panel', panel: 'terms-of-service'}},
    {id: 'privacy-policy', nested: true, label: 'Privacy Policy', icon: Shield, kind: {type: 'panel', panel: 'privacy-policy'}},
    {id: 'retention', nested: true, label: 'Data retention policy', icon: Cloud, kind: {type: 'panel', panel: 'retention'}},
  ]},
];

/** Pages that were merged into a parent. Old links still work and land on the matching block. */
export const PANEL_ALIAS: Partial<Record<PanelId, {panel: PanelId; anchor: string}>> = {
  plan: {panel: 'profile', anchor: 'plan'},
  theme: {panel: 'appearance', anchor: 'theme'}, glass: {panel: 'appearance', anchor: 'glass'}, motion: {panel: 'appearance', anchor: 'motion'},
  text: {panel: 'appearance', anchor: 'text'}, corners: {panel: 'appearance', anchor: 'corners'}, layout: {panel: 'appearance', anchor: 'density'},
  region: {panel: 'language-region', anchor: 'region'}, language: {panel: 'language-region', anchor: 'language'}, currency: {panel: 'language-region', anchor: 'currency'},
  template: {panel: 'invoice-defaults', anchor: 'template'}, terms: {panel: 'invoice-defaults', anchor: 'terms'}, numbering: {panel: 'invoice-defaults', anchor: 'numbering'},
  tax: {panel: 'invoice-defaults', anchor: 'tax'}, branding: {panel: 'invoice-defaults', anchor: 'branding'}, methods: {panel: 'connected', anchor: 'methods'},
  range: {panel: 'invoice-defaults', anchor: 'range'},
  sync: {panel: 'data', anchor: 'sync'}, offline: {panel: 'data', anchor: 'offline'}, storage: {panel: 'data', anchor: 'storage'}, export: {panel: 'data', anchor: 'export'},
  backup: {panel: 'data', anchor: 'backup'}, clear: {panel: 'data', anchor: 'clear'},
  contact: {panel: 'help-about', anchor: 'contact'}, report: {panel: 'help-about', anchor: 'report'}, status: {panel: 'help-about', anchor: 'status'},
  licenses: {panel: 'help-about', anchor: 'licenses'},
};

export const PANEL_TITLE: Record<PanelId, string> = {
  routines: 'Automation & AI', profile: 'Profile & plan', plan: 'Plan & Usage', connected: 'Connected Accounts', export: 'Import & Export', theme: 'Theme', glass: 'Liquid Glass', motion: 'Motion & sound',
  text: 'Text size & font', corners: 'Corner style', currency: 'Home currency', numbering: 'Invoice numbering', tax: 'Tax & discounts', terms: 'Payment terms',
  automation: 'Automated reminders', 'automation-history': 'Automation history', status: 'Service status', report: 'Report a problem',
  storage: 'Storage management', clear: 'Clear records', licenses: 'Licenses & acknowledgments', sync: 'Cloud sync',
  business: 'Business profiles', range: 'Default date range', offline: 'Offline access', privacy: 'Privacy & security',
  backup: 'Backup & restore', ai: 'AI preferences',
  region: 'Country or region', language: 'Language', layout: 'Display & layout', branding: 'Branding & logo', sessions: 'Active sessions',
  delete: 'Delete Account', 'terms-of-service': 'Terms of Service', 'privacy-policy': 'Privacy Policy', retention: 'Data retention policy',
  contact: 'Contact support', methods: 'Payment methods', template: 'Default invoice template', recurring: 'Recurring invoices',
  mfa: 'Two-factor authentication', 'email-gmail': 'Gmail', 'email-outlook': 'Outlook',
  appearance: 'Appearance', 'language-region': 'Language & region', 'invoice-defaults': 'Invoice defaults', notifications: 'Notifications',
  data: 'Data & storage', 'help-about': 'Support & about',
};

/** Pages opened from another settings page go back there, not to the Settings index. */
export const PANEL_PARENT: Partial<Record<PanelId, PanelId>> = {'email-gmail': 'connected', 'email-outlook': 'connected'};

export function isPanel(value: string | null): value is PanelId {
  return value !== null && Object.hasOwn(PANEL_TITLE, value);
}
