import { Component } from 'react';
import { Link, useNavigate } from 'react-router-dom';

function ErrorPage({ code, title, description, children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 px-4 py-10">
      <section className="w-full max-w-lg rounded-lg border border-stone-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-bold tracking-[0.2em] text-brand-primary">{code}</p>
        <h1 className="mt-3 text-2xl font-bold text-stone-900">{title}</h1>
        <p className="mt-2 text-sm text-stone-600">{description}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {children}
          <Link to="/" className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
            Go to home
          </Link>
        </div>
      </section>
    </main>
  );
}

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <ErrorPage
      code="404"
      title="Page not found"
      description="The page you requested does not exist, may have moved, or is not available for your current role."
    >
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="rounded-md bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark cursor-pointer"
      >
        Go back
      </button>
    </ErrorPage>
  );
}

export function ServerErrorPage() {
  return (
    <ErrorPage
      code="500"
      title="Something went wrong"
      description="The page could not be displayed. Please try again or return to the home page."
    >
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
      >
        Try again
      </button>
    </ErrorPage>
  );
}

export class AppErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('[AppRenderError]', error, info);
  }

  render() {
    return this.state.hasError ? <ServerErrorPage /> : this.props.children;
  }
}
