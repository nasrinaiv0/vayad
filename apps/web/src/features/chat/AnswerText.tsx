type Block = {kind: 'text'; text: string} | {kind: 'list'; items: string[]};

/** Lines that start with a dash become a list. Everything else stays the plain words that came. */
function blocks(text: string): Block[] {
  const found: Block[] = [];
  for (const line of text.split('\n')) {
    const item = /^\s*[-•]\s+(.+)$/.exec(line)?.[1];
    const last = found.at(-1);
    if (item && last?.kind === 'list') last.items.push(item);
    else if (item) found.push({kind: 'list', items: [item]});
    else if (last?.kind === 'text') last.text += '\n' + line;
    else found.push({kind: 'text', text: line});
  }
  return found.filter(block => block.kind === 'list' || block.text.trim().length > 0);
}

export function AnswerText({text}: {text: string}) {
  return <div className="answer-text">{blocks(text).map((block, i) => block.kind === 'list'
    ? <ul key={i}>{block.items.map((item, at) => <li key={at}>{item}</li>)}</ul>
    : <p key={i}>{block.text.trim()}</p>)}</div>;
}
