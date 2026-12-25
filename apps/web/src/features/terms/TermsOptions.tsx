import type {TermsText} from './terms';
import './terms.css';

/** Wording to choose from. "Use this" puts the text where it can still be edited. */
export function TermsOptions({options, value = '', onUse}: {options: readonly TermsText[]; value?: string; onUse: (text: string) => void}) {
  return <ul className="terms-options">{options.map(({title, text}) => {
    const label = value === text ? 'In use' : 'Use this';
    return <li key={text}>
      <h3>{title}</h3><p>{text}</p>
      <button type="button" className="button secondary" aria-label={`${label}: ${title}`} onClick={() => onUse(text)}>{label}</button>
    </li>;
  })}</ul>;
}
