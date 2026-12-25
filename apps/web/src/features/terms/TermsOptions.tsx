import {MAX_TERMS, type TermsText} from './terms';
import './terms.css';

/** Wording to choose from. The text lands where it can still be edited, in place of the text there or below it. */
export function TermsOptions({options, value = '', onUse}: {options: readonly TermsText[]; value?: string; onUse: (text: string) => void}) {
  const current = value.trim();
  return <ul className="terms-options">{options.map(({title, text}) => {
    const used = current === text;
    const both = current + '\n\n' + text;
    return <li key={text}>
      <h3>{title}</h3><p>{text}</p>
      <div className="terms-buttons">
        <button type="button" className="button secondary" aria-label={`${used ? 'In use' : 'Use this'}: ${title}`} onClick={() => onUse(text)}>{used ? 'In use' : 'Use this'}</button>
        {current && !current.includes(text) && both.length <= MAX_TERMS &&
          <button type="button" className="link-button" aria-label={`Add below mine: ${title}`} onClick={() => onUse(both)}>Add below mine</button>}
      </div>
    </li>;
  })}</ul>;
}
