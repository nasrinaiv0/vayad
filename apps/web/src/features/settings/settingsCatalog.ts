import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {
  Activity, Bell, BellRing, Building, CalendarDays, ChartLine, Cloud, CloudDownload, Coins, Database, Download, Droplet, FileText, Grid2X2,
  Globe, HardDrive, Hash, Image, KeyRound, LayoutDashboard, LifeBuoy, List, Lock, Mail, MapPin, MessageCircle, Palette, Percent,
  Repeat, Scale, ScanFace, Sparkles, Square, ScrollText, Shield, ShieldCheck, Smartphone, Trash, Type, User, UserX, Wallet, Bug, Workflow, Gauge,
} from 'lucide-react';
import type {IconType} from '../../components/ui/primitives';

export type RowKind =
  | {type: 'panel'; panel: PanelId}
  | {type: 'toggle'; pref: 'inAppAlerts' | 'paymentReminders' | 'showOutstanding'; description?: string}
  | {type: 'locked'; note: string}
  | {type: 'soon'; note: string}
  | {type: 'link'; to: 'help' | 'templates' | 'welcome'};

export type PanelId = 'profile' | 'plan' | 'connected' | 'export' | 'theme' | 'glass' | 'motion' | 'text' | 'currency' | 'numbering' |
  'tax' | 'terms' | 'corners' | 'automation' | 'automation-history' | 'status' | 'report' | 'storage' | 'clear' | 'licenses' | 'sync' |
  'business' | 'range' | 'offline' | 'privacy' | 'backup' | 'ai' | 'region' | 'language' | 'layout' | 'branding' | 'sessions' |
  'delete' | 'terms-of-service' | 'privacy-policy' | 'retention' | 'contact' | 'methods' | 'template' | 'recurring' | 'mfa' |
  'email-gmail' | 'email-outlook';

export interface SettingRow { id: string; label: string; icon: IconType; kind: RowKind; danger?: boolean; keywords?: string }
export interface SettingSection { title: string; rows: SettingRow[] }

const soon = (note = 'Not available yet'): RowKind => ({type: 'soon', note});

export const SETTINGS: readonly SettingSection[] = [
  {title: 'Account', rows: [
    {id: 'profile', label: 'Profile', icon: User, kind: {type: 'panel', panel: 'profile'}},
    {id: 'business', label: 'Business profiles', icon: Building, kind: {type: 'panel', panel: 'business'}},
    {id: 'design', label: 'Business details & invoice design', icon: Palette, kind: {type: 'link', to: 'welcome'}, keywords: 'logo brand onboarding premium template'},
    {id: 'export', label: 'Import & Export', icon: Download, kind: {type: 'panel', panel: 'export'}},
    {id: 'plan', label: 'Plan & Usage', icon: Gauge, kind: {type: 'panel', panel: 'plan'}},
    {id: 'connected', label: 'Connected Accounts', icon: Grid2X2, kind: {type: 'panel', panel: 'connected'}, keywords: 'email gmail outlook payment paymongo maya integrations'},
  ]},
  {title: 'Appearance', rows: [
    {id: 'theme', label: 'Theme', icon: Palette, kind: {type: 'panel', panel: 'theme'}, keywords: 'dark light mode corners squircle rounded'},
    {id: 'glass', label: 'Liquid Glass', icon: Droplet, kind: {type: 'panel', panel: 'glass'}, keywords: 'transparency blur'},
    {id: 'motion', label: 'Motion & sound', icon: Sparkles, kind: {type: 'panel', panel: 'motion'}, keywords: 'animation startup intro splash sound effects audio reduce motion'},
    {id: 'text', label: 'Text size & font', icon: Type, kind: {type: 'panel', panel: 'text'}, keywords: 'accessibility large'},
    {id: 'region', label: 'Country or region', icon: MapPin, kind: {type: 'panel', panel: 'region'}},
    {id: 'language', label: 'Language', icon: Globe, kind: {type: 'panel', panel: 'language'}},
    {id: 'currency', label: 'Home currency', icon: Coins, kind: {type: 'panel', panel: 'currency'}},
    {id: 'corners', label: 'Corner style', icon: Square, kind: {type: 'panel', panel: 'corners'}, keywords: 'squircle rounded radius shape'},
    {id: 'layout', label: 'Display & layout', icon: LayoutDashboard, kind: {type: 'panel', panel: 'layout'}},
  ]},
  {title: 'Invoice Preferences', rows: [
    {id: 'template', label: 'Default invoice template', icon: FileText, kind: {type: 'panel', panel: 'template'}},
    {id: 'numbering', label: 'Invoice numbering', icon: Hash, kind: {type: 'panel', panel: 'numbering'}},
    {id: 'tax', label: 'Tax & discounts', icon: Percent, kind: {type: 'panel', panel: 'tax'}, keywords: 'vat bir'},
    {id: 'terms', label: 'Payment terms', icon: CalendarDays, kind: {type: 'panel', panel: 'terms'}, keywords: 'due net days'},
    {id: 'branding', label: 'Branding & logo', icon: Image, kind: {type: 'panel', panel: 'branding'}},
    {id: 'methods', label: 'Payment methods', icon: Wallet, kind: {type: 'panel', panel: 'methods'}, keywords: 'qr link paymongo maya'},
  ]},
  {title: 'Notifications', rows: [
    {id: 'push', label: 'Push notifications', icon: Bell, kind: {type: 'locked', note: 'Push delivery is unavailable in this release.'}},
    {id: 'email-notify', label: 'Email notifications', icon: Mail, kind: {type: 'locked', note: 'Email delivery requires an approved provider connection.'}},
    {id: 'alerts', label: 'In-App Alerts', icon: MessageCircle, kind: {type: 'toggle', pref: 'inAppAlerts', description: 'Show the Upcoming section on Home.'}},
    {id: 'reminders', label: 'Payment reminders', icon: BellRing, kind: {type: 'toggle', pref: 'paymentReminders', description: 'Show scheduled reminders on Home when in-app alerts are on. This does not send reminders.'}},
  ]},
  {title: 'Security & Privacy', rows: [
    {id: 'lock', label: 'App lock', icon: Lock, kind: soon('Requires the mobile app')},
    {id: 'biometric', label: 'Face ID / Fingerprint', icon: ScanFace, kind: {type: 'locked', note: 'Requires the mobile app'}},
    {id: 'privacy', label: 'Security & privacy', icon: ShieldCheck, kind: {type: 'panel', panel: 'privacy'}},
    {id: 'mfa', label: 'Two-factor authentication', icon: KeyRound, kind: {type: 'panel', panel: 'mfa'}},
    {id: 'sessions', label: 'Active sessions', icon: Smartphone, kind: {type: 'panel', panel: 'sessions'}},
    {id: 'ai-share', label: 'AI data sharing', icon: AriesGlyph, kind: {type: 'panel', panel:'ai'}},
    {id: 'clear', label: 'Clear records', icon: Trash, kind: {type: 'panel', panel: 'clear'}, danger: true, keywords: 'delete clear data on this device'},
    {id: 'delete', label: 'Delete Account', icon: UserX, kind: {type: 'panel', panel: 'delete'}, danger: true},
  ]},
  {title: 'Invoice History', rows: [
    {id: 'outstanding', label: 'Show outstanding balances', icon: List, kind: {type: 'toggle', pref: 'showOutstanding'}},
    {id: 'range', label: 'Default date range', icon: CalendarDays, kind: {type: 'panel', panel: 'range'}},
  ]},
  {title: 'Data & Sync', rows: [
    {id: 'sync', label: 'Cloud sync', icon: Repeat, kind: {type: 'panel', panel: 'sync'}},
    {id: 'backup', label: 'Backup & restore', icon: CloudDownload, kind: {type: 'panel', panel: 'backup'}},
    {id: 'storage', label: 'Storage management', icon: Database, kind: {type: 'panel', panel: 'storage'}},
    {id: 'offline', label: 'Offline access', icon: HardDrive, kind: {type: 'panel', panel: 'offline'}},
  ]},
  {title: 'Automation & AI', rows: [
    {id: 'recurring', label: 'Recurring invoices', icon: Repeat, kind: {type: 'panel', panel: 'recurring'}},
    {id: 'automation', label: 'Automated reminders', icon: Workflow, kind: {type: 'panel', panel: 'automation'}, keywords: 'schedule rules if else follow up due date'},
    {id: 'ai', label: 'AI preferences', icon: AriesGlyph, kind: {type: 'panel', panel: 'ai'}},
    {id: 'history', label: 'Automation history', icon: ChartLine, kind: {type: 'panel', panel: 'automation-history'}},
  ]},
  {title: 'Support', rows: [
    {id: 'help', label: 'Help Center', icon: LifeBuoy, kind: {type: 'link', to: 'help'}},
    {id: 'contact', label: 'Contact support', icon: MessageCircle, kind: {type: 'panel', panel: 'contact'}},
    {id: 'report', label: 'Report a problem', icon: Bug, kind: {type: 'panel', panel: 'report'}},
    {id: 'status', label: 'Service status', icon: Activity, kind: {type: 'panel', panel: 'status'}},
  ]},
  {title: 'Legal', rows: [
    {id: 'terms-of-service', label: 'Terms of Service', icon: ScrollText, kind: {type: 'panel', panel: 'terms-of-service'}},
    {id: 'privacy-policy', label: 'Privacy Policy', icon: Shield, kind: {type: 'panel', panel: 'privacy-policy'}},
    {id: 'retention', label: 'Data retention policy', icon: Cloud, kind: {type: 'panel', panel: 'retention'}},
    {id: 'licenses', label: 'Licenses & acknowledgments', icon: Scale, kind: {type: 'panel', panel: 'licenses'}},
  ]},
];

export const PANEL_TITLE: Record<PanelId, string> = {
  profile: 'Profile', plan: 'Plan & Usage', connected: 'Connected Accounts', export: 'Import & Export', theme: 'Theme', glass: 'Liquid Glass', motion: 'Motion & sound',
  text: 'Text size & font', corners: 'Corner style', currency: 'Home currency', numbering: 'Invoice numbering', tax: 'Tax & discounts', terms: 'Payment terms',
  automation: 'Automated reminders', 'automation-history': 'Automation history', status: 'Service status', report: 'Report a problem',
  storage: 'Storage management', clear: 'Clear records', licenses: 'Licenses & acknowledgments', sync: 'Cloud sync',
  business: 'Business profiles', range: 'Default date range', offline: 'Offline access', privacy: 'Security & privacy',
  backup: 'Backup & restore', ai: 'AI preferences',
  region: 'Country or region', language: 'Language', layout: 'Display & layout', branding: 'Branding & logo', sessions: 'Active sessions',
  delete: 'Delete Account', 'terms-of-service': 'Terms of Service', 'privacy-policy': 'Privacy Policy', retention: 'Data retention policy',
  contact: 'Contact support', methods: 'Payment methods', template: 'Default invoice template', recurring: 'Recurring invoices',
  mfa: 'Two-factor authentication', 'email-gmail': 'Gmail', 'email-outlook': 'Outlook',
};

/** Pages opened from another settings page go back there, not to the Settings index. */
export const PANEL_PARENT: Partial<Record<PanelId, PanelId>> = {'email-gmail': 'connected', 'email-outlook': 'connected'};

export function isPanel(value: string | null): value is PanelId {
  return value !== null && Object.hasOwn(PANEL_TITLE, value);
}
