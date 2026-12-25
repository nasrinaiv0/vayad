import {hasFields, isArrayOf, isInt, isString} from '../../lib/api';
import {callConsole, ConsoleError, isWhen, keyOf} from './consoleData';

export const REPORT_REASONS = {offensive: 'Rude or hateful', unsafe: 'Harmful or unsafe', wrong: 'Wrong or misleading', other: 'Something else'} as const;
export const REPORT_FEATURES = {chat: 'Chat answer', terms: 'Terms', design: 'Design', background: 'Background'} as const;

/** What someone reported about AI. Who reported it is not part of it. */
export interface AiReport {id: number; at: string; feature: keyof typeof REPORT_FEATURES; reason: keyof typeof REPORT_REASONS; note: string; answer: string}

const isReport = (v: unknown): v is AiReport => hasFields(v, {
  id: isInt, at: isWhen, feature: keyOf(REPORT_FEATURES), reason: keyOf(REPORT_REASONS), note: isString, answer: isString});

export async function readAiReports(owner: string, signal: AbortSignal): Promise<AiReport[]> {
  const value = await callConsole(owner, 'console_ai_reports', {}, signal);
  if (isArrayOf(value, isReport)) return value;
  throw new ConsoleError('Unexpected reply', 'failed');
}
