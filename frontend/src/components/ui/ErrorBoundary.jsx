import React from 'react';

export default class ErrorBoundary extends React.Component {
  state = { error: null, resetKey: 0 };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[Orvexa UI error]', error, info.componentStack);
  }

  recover = () => this.setState((state) => ({ error: null, resetKey: state.resetKey + 1 }));

  render() {
    if (this.state.error) {
      return (
        <section className="cd ui-error" role="alert" aria-live="assertive">
          <h2>{this.props.title || 'This section could not load'}</h2>
          <p>{this.props.message || 'We recorded the error in the browser console. Your other workspace pages are still available.'}</p>
          <div className="rw wr">
            <button type="button" className="bt" onClick={this.recover}>Try again</button>
            {this.props.onReturn && (
              <button type="button" className="bt s" onClick={this.props.onReturn}>Return to Overview</button>
            )}
          </div>
        </section>
      );
    }
    return <div key={this.state.resetKey}>{this.props.children}</div>;
  }
}
