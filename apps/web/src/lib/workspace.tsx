import {forgetAccounts} from './leftRecords';
import {personalRequest} from './personalRecords';
import {recordTerms} from './termsAcceptance';
import {fixtureWorkspace} from '../utils/supabase/client';
import {createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import type {components} from '../schema';
import {ApiError, getJson, hasFields, isArrayOf, isDecimal, isInt, isObject, isString, nullable} from './api';

export type DemoWorkspace = components['schemas']['DemoWorkspace'];
export type DemoInvoice = components['schemas']['DemoInvoice'];
export type DemoClient = components['schemas']['DemoClient'];
export type InvoiceStatus = DemoInvoice['status'];
export type Capabilities = components['schemas']['Capabilities'];

const STATUSES: readonly InvoiceStatus[] = ['draft', 'ready', 'sent', 'partially_paid', 'paid', 'overdue', 'void'];

const isMonth = (v: unknown) => hasFields(v, {month: isString, collected_minor: isInt});
const isActivity = (v: unknown) => hasFields(v, {at: isString, kind: isString, summary: isString, source: isString, certainty: isString});

function isInvoice(v: unknown): v is DemoInvoice {
  return hasFields(v, {
    id: isString, number: isString, client_id: isString, client_name: isString, currency: isString,
    total_minor: isInt, paid_minor: isInt, outstanding_minor: isInt, issue_date: isString, due_date: isString,
    status: s => STATUSES.includes(s as InvoiceStatus), subtotal: isDecimal, tax_total: isDecimal,
    paid_at: nullable(isString), next_send_local: nullable(isString),
    lines: l => Array.isArray(l) && l.every(x => hasFields(x, {description: isString, quantity: isString, unit_price: isDecimal, amount: isDecimal})),
    schedule: l => Array.isArray(l) && l.every(x => hasFields(x, {step: isString, local: isString, state: isString})),
  });
}

function isClient(v: unknown): v is DemoClient {
  return hasFields(v, {
    id: isString, name: isString, email: isString, since: isString, invoice_count: isInt,
    invoiced_minor: isInt, collected_minor: isInt, outstanding_minor: isInt, overdue_minor: isInt,
    avg_days_to_pay: nullable(isInt), series: s => Array.isArray(s) && s.every(isMonth),
    activity: a => Array.isArray(a) && a.every(isActivity),
  });
}

export function isDemoWorkspace(v: unknown): v is DemoWorkspace {
  return isObject(v) && v.label === 'Fictional sample data' && isString(v.as_of) && isString(v.timezone) &&
    isArrayOf(v.invoices, isInvoice) && isArrayOf(v.clients, isClient) && isInt(v.active_clients) &&
    Array.isArray(v.totals) && v.totals.every(t => hasFields(t, {
      currency: isString, invoiced_minor: isInt, collected_minor: isInt, outstanding_minor: isInt,
      overdue_minor: isInt, due_soon_minor: isInt, collection_rate_bp: isInt, trend_bp: nullable(isInt),
      series: s => Array.isArray(s) && s.every(isMonth),
    })) && Array.isArray(v.upcoming) && Array.isArray(v.exceptions);
}

export function isCapabilities(v: unknown): v is Capabilities {
  return hasFields(v, {complete_drafts_configured: b => b === undefined || typeof b === 'boolean',
    draft_privacy_configured: b => b === undefined || typeof b === 'boolean',
    mode: m => m === 'draft-only', issuance: b => b === false, email_live: b => b === false,
    payments_live: b => b === false, ai_assistant: b => typeof b === 'boolean', demo_fixtures: b => typeof b === 'boolean'});
}

export function isAccountReport(value:unknown): value is Capabilities {
  return isCapabilities(value) && value.verified_identity === true && typeof value.premium_designs === 'boolean';
}

export type WorkspaceState =
  | {status: 'loading'}
  | {status: 'error'; message: string}
  | {status: 'empty'}
  | {status: 'ready'; data: DemoWorkspace};

interface WorkspaceContextValue {
  owner:string|null;
  state: WorkspaceState;
  capabilities: Capabilities | null;
  retry: () => void;
  /** Reads the plan again and rejects unless it includes Premium now. A cached plan never passes. */
  confirmSubscription: (signal: AbortSignal) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({owner:null, state: {status: 'loading'}, capabilities: null, retry: () => undefined,
  confirmSubscription: () => Promise.reject(new ApiError('No workspace', 401))});

export function WorkspaceDataProvider({owner,children}: {owner:string|null;children: ReactNode}) {
  const [state, setState] = useState<WorkspaceState>({status: 'loading'});
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Plan reads can overlap. Order them by when they started, so a slow older grant never replaces a newer downgrade.
  const reads = useRef({started: 0, applied: 0});

  // This account is verified by now. The sample workspace has no places to give out, so what someone else left goes here.
  // Everywhere else it goes when this account gets a place on the device.
  useEffect(() => {
    if (!owner) return;
    if (fixtureWorkspace) forgetAccounts(owner);
    void recordTerms(owner);
  }, [owner]);

  useEffect(() => {
    const controller = new AbortController();
    setState({status: 'loading'});
    setCapabilities(null);
    let checking = true;
    const load = () => owner && !fixtureWorkspace
      ? personalRequest(owner, '/api/v1/capabilities', 'GET', isAccountReport, controller.signal)
      : getJson('/api/v1/capabilities', isCapabilities, controller.signal);
    load()
      .then(caps => {
        if (controller.signal.aborted) return undefined;
        setCapabilities(caps);
        if (!fixtureWorkspace || !caps.demo_fixtures) {
          setState({status: 'empty'});
          return undefined;
        }
        return getJson('/api/v1/demo/workspace', isDemoWorkspace, controller.signal).then(data => setState({status: 'ready', data}));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) setState({status: 'empty'});
        else setState({status: 'error', message: error instanceof Error ? error.message : 'Workspace unavailable'});
      }).finally(()=>{checking=false;});
    // Serialise refreshes so an older response cannot supersede a downgrade. A transient
    // outage leaves the open editor intact. All paid operations still require server approval.
    const refresh = () => {
      if (checking || document.hidden || !owner || fixtureWorkspace) return;
      checking = true;
      const read = ++reads.current.started;
      void load().then(next => {
        if (controller.signal.aborted || read < reads.current.applied) return;
        reads.current.applied = read;
        setCapabilities(next);
        setState({status:'empty'});
      }).catch((error:unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          setCapabilities(null);
          setState({status:'error',message:'Your session needs verification.'});
        }
      }).finally(()=>{checking=false;});
    };
    if (!fixtureWorkspace) document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 300000);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange',refresh);
      controller.abort();
    };
  }, [attempt,owner]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const confirmSubscription = useCallback(async (signal: AbortSignal) => {
    // The isolated fixture server has no accounts or plans to check.
    if (fixtureWorkspace) return;
    if (!owner) throw new ApiError('Sign in again to continue.', 401);
    const read = ++reads.current.started;
    const next = await personalRequest(owner, '/api/v1/capabilities', 'GET', isAccountReport, signal);
    if (read >= reads.current.applied) {
      reads.current.applied = read;
      setCapabilities(next);
    }
    if (next.premium_designs !== true) throw new ApiError('Premium is required.', 403);
  }, [owner]);
  return <WorkspaceContext.Provider value={{owner,state, capabilities, retry, confirmSubscription}}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspaceData(): WorkspaceContextValue {
  return useContext(WorkspaceContext);
}

export function primaryTotals(data: DemoWorkspace) {
  return data.totals[0] ?? null;
}

export const STATUS_LABEL: Readonly<Record<InvoiceStatus, string>> = {
  draft: 'Not sent', ready: 'Ready', sent: 'Sent', partially_paid: 'Partly paid', paid: 'Paid', overdue: 'Overdue', void: 'Void',
};
