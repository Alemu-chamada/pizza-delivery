import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Card, Button } from './UI';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    if (import.meta.env.DEV) {
      console.error('Unhandled UI error:', error, info);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.assign('/');
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="grid min-h-screen place-items-center bg-cream px-5 py-16 text-center">
          <Card className="max-w-md p-8">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-red-50 text-red-600">
              <AlertCircle size={32} />
            </span>
            <h1 className="mt-5 font-display text-2xl font-bold text-ink">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm leading-6 text-stone-600">
              An unexpected error occurred while rendering this page. Please reload to continue.
            </p>
            <Button className="mt-6 gap-2" onClick={this.handleReset}>
              <RefreshCw size={16} /> Return home
            </Button>
          </Card>
        </main>
      );
    }

    return this.props.children;
  }
}
