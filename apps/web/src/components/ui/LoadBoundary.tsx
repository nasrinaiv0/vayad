import {Component, type ErrorInfo, type ReactNode} from 'react';
import {RefreshCw, WifiOff} from 'lucide-react';
import {Icon} from './primitives';
import {Dialog} from './Dialog';

type Props = {
  /** Where the failure happened, for the structured log. */
  area: string;
  /** 'view' fills the content area; 'dialog' opens a small centred dialog the user can close. */
  kind: 'view' | 'dialog';
  /** Clears the opener's state so a failed dialog can be dismissed. Dialog boundaries only. */
  onClose?: () => void;
  /** Another way to get there, in place of reloading. Dialog boundaries only. */
  instead?: ReactNode;
  children: ReactNode;
};
type State = {failed: boolean};

/**
 * Catches a lazily loaded screen or dialog that fails to load or render, so the app never goes
 * blank. React.lazy keeps a rejected import, so the recovery is a reload, which also picks up
 * fresh file names after a deployment.
 */
export class LoadBoundary extends Component<Props, State> {
  override state: State = {failed: false};

  static getDerivedStateFromError(): State {
    return {failed: true};
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[vayad] screen failed to load', {area: this.props.area, error, componentStack: info.componentStack});
  }

  private close = () => {
    this.setState({failed: false});
    this.props.onClose?.();
  };

  override render() {
    if (!this.state.failed) return this.props.children;
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    const title = offline ? 'You’re offline' : 'This didn’t load';
    const body = offline
      ? 'This part of Vayad needs a connection to open the first time. Your open invoice is safe on this device.'
      : 'Something went wrong while opening this part of Vayad. Reloading usually fixes it.';
    const reload = <button type="button" className="button primary" onClick={() => window.location.reload()}>
      <Icon as={RefreshCw} size={16}/>Reload
    </button>;

    if (this.props.kind === 'dialog') {
      return <Dialog open size="sm" title={title} description={body} onClose={this.close}>
        <div className="button-row stretch">
          <button type="button" className="button secondary" data-autofocus onClick={this.close}>Close</button>
          {this.props.instead ?? reload}
        </div>
      </Dialog>;
    }
    return <section className="load-failed" role="alert">
      <span className="load-failed-icon" aria-hidden="true"><Icon as={offline ? WifiOff : RefreshCw} size={22}/></span>
      <h2>{title}</h2>
      <p>{body}</p>
      {reload}
    </section>;
  }
}
