/** Most days nothing is ready, so this code is asked for only when something is. */
export const loadReadyList = () => import('./ReadyList').then(m => ({default: m.ReadyList}));
