import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('UI error:', error, info?.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <h1 className="text-2xl font-extrabold">Something went wrong</h1>
        <p className="max-w-md text-mute">The app hit an unexpected problem. Your messages are safe. Reloading usually fixes it.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>Reload ConnectSphere</button>
      </div>
    );
  }
}
