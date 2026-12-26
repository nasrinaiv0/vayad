import {Fragment} from 'react';
import {BrandMark} from './BrandMark';
import {labelled, updatedOn} from './readingText';
import '../../styles/reading.css';
import documents from '../../../../../contracts/policies/documents.json';

export {documents};

export function ReadingTitle({title, version}: {title: string; version: string}) {
  return <div className="reader-card reader-heading">
    <div>
      <p className="reader-kicker">Vayad by NasrinAI</p>
      <strong className="reader-title">{title}</strong>
      <span className="reader-note">{updatedOn(version)}</span>
    </div>
    <span className="reader-brand" aria-hidden="true">
      <BrandMark size={34}/>Vayad
    </span>
  </div>;
}

/** Never treat policy or help content as markup. Link only the two published NasrinAI mailboxes. */
export function ReadingBody({body}: {body: string}) {
  return <>{body.split('\n\n').map((paragraph, i) => {
    const {label, text} = labelled(paragraph);
    return <Fragment key={i}>{i > 0 && '\n'}<p>{label && <strong>{label}</strong>}{text.split(/((?:dpo|support)@nasrinai\.com)/).map((part, j) =>
      j%2 ? <a key={j} href={'mailto:'+part}>{part}</a> : part)}</p></Fragment>;
  })}</>;
}
