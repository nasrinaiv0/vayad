import type {CSSProperties} from 'react';
import {endOf, LENGTH, SCENES, type Said, type Scene} from './scenes';

/** A word is there a moment before it is spoken, as a reader expects. */
const EARLY = .1;
const PREMIUM = <span className="film-tag">Premium</span>;

/** What is said word by word, each word at its place in the sentence. */
function Sentence({said, leaves, premium}: {said: Said; leaves: number; premium: boolean}) {
  const words = said.text.split(' '), length = said.text.length;
  let before = 0;
  return <p className={'film-' + said.as} style={{'--in': `${said.at}s`, '--out': `${leaves}s`} as CSSProperties}>{premium && PREMIUM}{words.map((word, at) => {
    const when = said.at + (said.until - said.at) * before / length - EARLY;
    before += word.length + 1;
    return <span key={at}><span style={{animationDelay: `${when.toFixed(3)}s`}}>{word}</span>{' '}</span>;
  })}</p>;
}

/** A title stays until the next one, a line until the next line or title. The last words stay until the film has gone. */
function leaves(scene: Scene, at: number): number {
  const said = scene.said[at];
  const next = scene.said.slice(at + 1).find(other => other.as === 'title' || said?.as === 'line');
  return (next?.at ?? (scene === SCENES[4] ? LENGTH + 1 : endOf(scene))) - .3;
}

/** Everything the film says, on the film's clock. Only for the eye: `SceneText` says the same to a screen reader. */
export function SpokenWords() {
  return <div className="film-spoken" data-clock aria-hidden="true">
    {SCENES.map(scene => scene.said.map((said, at) =>
      <Sentence key={scene.id + at} said={said} leaves={leaves(scene, at)} premium={scene.premium === true && scene.said[at - 1]?.text.startsWith(scene.title) === true}/>))}
  </div>;
}

const plain = (scene: Scene) => scene.said.filter(({text}) => !text.startsWith(scene.title)).map(({text}) => text).join(' ');

/** A scene as a title and its text, for a still picture and for a screen reader. */
export function SceneText({scene}: {scene: Scene}) {
  return <div className="film-text"><h1>{scene.title}</h1><p>{scene.premium && PREMIUM}{plain(scene)}</p></div>;
}
