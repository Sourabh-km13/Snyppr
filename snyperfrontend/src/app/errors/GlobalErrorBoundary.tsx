import { Component, type ReactNode } from 'react';
import { AppErrorScreen } from './AppErrorScreen';

type State = { failure: { error: unknown } | null };

export class GlobalErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failure: null };

  static getDerivedStateFromError(error: unknown): State {
    return { failure: { error } };
  }

  componentDidCatch() {
    if (import.meta.env.PROD) console.error('[Snyppr] The application could not render.');
  }

  render() {
    if (this.state.failure) {
      return <AppErrorScreen error={this.state.failure.error} onRetry={() => this.setState({ failure: null })} />;
    }
    return this.props.children;
  }
}
