export const FOX = '/fox/welcome.webp';
/** Long enough for a normal phone connection. On a slower one the film starts and the fox joins it later. */
const PATIENCE_MS = 1200;

/** Fetches the fox beside the film's own code, so the first scene doesn't open on an empty stage. */
export function foxReady(): Promise<unknown> {
  const fox = new Image();
  fox.src = FOX;
  return Promise.race([fox.decode().catch(() => undefined), new Promise(done => window.setTimeout(done, PATIENCE_MS))]);
}
