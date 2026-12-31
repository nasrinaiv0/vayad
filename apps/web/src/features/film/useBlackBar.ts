import {useEffect} from 'react';
import {filmFullScreen} from '../../utils/android';

/**
 * Colours the phone's status bar black with the stage and gives the page its own colours back afterwards. Newer iPhone
 * browsers look at the page's background instead of these tags. film.css makes that black as well.
 */
export function useBlackBar(on: boolean) {
  useEffect(() => {
    if (!on) return undefined;
    const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(tag => ({tag, before: tag.content}));
    for (const {tag} of tags) tag.content = '#000000';
    filmFullScreen(true);
    return () => {
      for (const {tag, before} of tags) tag.content = before;
      filmFullScreen(false);
    };
  }, [on]);
}
