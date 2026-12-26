import {expect, test} from '@playwright/test';
import {checkWords, textsIn} from '../../../tools/words';

test('no text calls an invoice a draft or an estimate', () => {
  const {wrong, unused} = checkWords();
  expect(wrong.map(({file, line, text}) => `${file}:${line}: ${text}`), 'Texts to change, or to allow with a reason in tools/words.ts').toEqual([]);
  expect(unused.map(({file, text}) => `${file} ${String(text)}`), 'No longer needed in ALLOWED').toEqual([]);
});

test('the check reads what a person reads, and leaves names in the code alone', () => {
  const texts = (code: string) => textsIn('page.tsx', code).map(({text}) => text);
  expect(texts('const a = <p>Your draft is safe</p>;')).toEqual(['Your draft is safe']);
  expect(texts('const a = <p>{n} {n === 1 ? "draft" : "drafts"}</p>;')).toEqual(['draft', 'drafts']);
  expect(texts('const a = <button aria-label="Delete draft"/>;')).toEqual(['Delete draft']);
  expect(texts('const a = {title: `Estimate ${number}`, name: "estimate.pdf"};')).toEqual(['Estimate …', 'estimate.pdf']);
  expect(texts('const a = <div className="draft page" id="draft">{status === "draft" && <Draft kind="draft"/>}</div>;')).toEqual([]);
  expect(texts('import {draft} from "./draft"; const url = "/api/v1/personal/drafts/"; const row = {kind: "draft"};')).toEqual([]);
});
