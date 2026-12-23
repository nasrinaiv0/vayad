/**
 * The soft edge of a bar that pages scroll beneath, as on iOS: the page blurs a little where the bar begins and
 * more and more towards the edge of the screen. Each layer is fully in before the next, stronger one starts, so
 * sharp text never shows through and no band or line is visible. shell.css draws it; without glass it is hidden.
 */
export function EdgeBlur() {
  return <span className="edge-blur" aria-hidden="true"><i/><i/><i/><i/></span>;
}
