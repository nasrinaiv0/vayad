import {documents} from '../../components/ui/Reading';

/** What people come to Help for, in the order they meet it. Every answer in the shared document names one of these. */
const TOPICS = ['Start', 'Invoices', 'Payments', 'Templates', 'Automation', 'Aries', 'Account & privacy'] as const;

export type HelpAnswer = typeof documents.support.sections[number];
export interface HelpTopic { title: typeof TOPICS[number]; answers: HelpAnswer[] }

const plain = (text: string) => text.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Every topic, or only the answers that contain all the words asked for. */
export function findAnswers(query: string): HelpTopic[] {
  const words = plain(query).split(' ').filter(Boolean);
  return TOPICS.map(title => ({title, answers: documents.support.sections.filter(answer => {
    if (answer.topic !== title) return false;
    const text = plain([answer.topic, answer.heading, answer.body].join(' '));
    return words.every(word => text.includes(word));
  })})).filter(topic => topic.answers.length);
}
