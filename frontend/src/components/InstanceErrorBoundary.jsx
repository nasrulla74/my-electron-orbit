import React from "react";

export default class InstanceErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(
      "[Orbit instance page]",
      error?.stack || String(error),
      info.componentStack
    );
  }

  render() {
    if (this.state.error) {
      return (
        <section className="srv-panel">
          <h2>Could not display this instance</h2>

          <p>
            The page encountered an error.
            No server action was requested by this error handler.
          </p>

          <pre
            className="odoo-logs"
            style={{ whiteSpace: "pre-wrap" }}
          >
            {String(
              this.state.error.message ||
              this.state.error
            )}
          </pre>

          <button
            className="secondary"
            onClick={this.props.onBack}
          >
            Back to instances
          </button>
        </section>
      );
    }

    return this.props.children;
  }
}