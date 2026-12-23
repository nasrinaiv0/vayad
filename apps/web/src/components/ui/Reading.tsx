import {Fragment} from 'react';
import {BrandMark} from './BrandMark';
import documents from '../../../../../contracts/policies/documents.json';

export {documents};

export function ReadingTitle({title, help = false}: {title: string; help?: boolean}) {
  return <div className={'reader-card reader-heading' + (help ? ' reader-help' : '')}>
    {help && <img alt="" className="reader-mascot" src="/fox/welcome.webp" width={80} height={80}/>}
    <div>
      <p className="reader-kicker">Vayad · {help ? 'Help & support' : 'Important information'}</p>
      <strong className="reader-title">{title}</strong>
      <span className="reader-note">{help ? 'Quick answers about drafts, reminders and your data.' : 'Updated 23 December 2026'}</span>
    </div>
    {!help && <span className="reader-brand" aria-hidden="true">
      <BrandMark size={34}/>Vayad
    </span>}
  </div>;
}

/** Never treat policy or help content as markup. Link only the two published NasrinAI mailboxes. */
export function ReadingBody({body}: {body: string}) {
  return <>{body.split('\n\n').map((paragraph, i) =>
    <Fragment key={i}>{i > 0 && '\n'}<p>{paragraph.split(/((?:dpo|support)@nasrinai\.com)/).map((part, j) =>
      j%2 ? <a key={j} href={'mailto:'+part}>{part}</a> : part)}</p></Fragment>)}</>;
}
