import {expect, test} from '@playwright/test';
import cases from '../../../contracts/messages/cases.json' with {type: 'json'};
import {wayToSend, type Channel, type Device, type Reach} from '../src/features/send/links';
import {reminderText, shortReminder, VIBER_LIMIT} from '../src/features/send/message';

const CHANNELS: readonly Channel[] = ['email', 'whatsapp', 'messenger', 'instagram', 'viber', 'telegram', 'line', 'sms'];
const DEVICES: readonly Device[] = ['iphone', 'android', 'computer'];
const nobody: Reach = {email: '', phone: '', messenger: '', instagram: '', telegram: ''};
const named = <T extends string>(list: readonly T[], value: string): T => {
  const found = list.find(item => item === value);
  if (!found) throw new Error('A case names something unknown: ' + value);
  return found;
};

// The iPhone app runs the same cases, so a client gets the same reminder from either.
test('reminders and the links that carry them follow the shared cases', () => {
  for (const {why, reminder, text, short} of cases.reminders) {
    expect(reminderText(reminder), why).toBe(text);
    expect(shortReminder(reminder), why).toBe(short);
  }
  for (const {channel, device, reach, way} of cases.ways) {
    expect(wayToSend(named(CHANNELS, channel), reach, cases.message, named(DEVICES, device)), `${channel} on ${device}`).toEqual(way);
  }
  expect(new Set(cases.ways.map(way => way.channel)).size).toBe(CHANNELS.length);
});

test('a short reminder always fits and always keeps the amount and the date', () => {
  const reminder = {words: 'Kumusta 😀 '.repeat(60), business: '工作室'.repeat(30), label: '見積'.repeat(40), currency: 'PHP', balance: '99999999999999.99', dueDate: '2026-09-30', payments: []};
  const short = shortReminder(reminder);
  expect(short.length).toBeLessThanOrEqual(VIBER_LIMIT);
  expect(short).toContain('PHP 99,999,999,999,999.99, due Sep 30, 2026');
  expect(short).not.toMatch(/\p{Surrogate}/u);
});

test('what a client is called can never change where a link goes', () => {
  const trick = {...nobody, messenger: '../evil?x=', instagram: 'a/b#c', telegram: 'x&y=z', email: 'a@b.test?bcc=c@d.test', phone: '+63 900"><script>'};
  for (const channel of CHANNELS) for (const device of DEVICES) {
    const way = wayToSend(channel, trick, {text: 'Broken \ud83d letter & more', short: 'Hi', subject: 'A&bcc=x@y.test'}, device);
    if (!('opening' in way)) continue;
    const {href} = way.opening;
    expect(href).not.toMatch(/["<>\s]/);
    if (channel === 'sms') continue;
    const {protocol, host, pathname, searchParams} = new URL(href);
    expect(['mailto:', 'https:', 'viber:']).toContain(protocol);
    if (protocol === 'https:') expect(['wa.me', 'm.me', 'ig.me', 'www.instagram.com', 't.me', 'line.me']).toContain(host);
    expect(searchParams.has('bcc')).toBe(false);
    expect(pathname.split('/')).not.toContain('..');
  }
});
