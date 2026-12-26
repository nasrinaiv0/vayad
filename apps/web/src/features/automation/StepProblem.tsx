/** The sheet may be scrolled down when Save finds the problem, so the note brings itself into view. */
const show = (note: HTMLElement | null) => note?.scrollIntoView({block: 'nearest'});

/** What keeps a reminder from being saved, above its fields. */
export function StepProblem({notes}: {notes: readonly string[]}) {
  return <div ref={show} className="step-problem" role="alert">{notes.map(note => <p key={note}>{note}</p>)}</div>;
}
