import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const DisplayIntroPreview = lazy(() =>
  import('./intro/DisplayIntroPreview').then((m) => ({ default: m.DisplayIntroPreview }))
);

function isDisplayIntroPreviewRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('preview') === 'display-intro' ||
    window.location.pathname === '/intro-preview' ||
    window.location.hash === '#display-intro-preview'
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {isDisplayIntroPreviewRoute() ? (
        <Suspense fallback={<div className="min-h-[100dvh] bg-black" />}>
          <DisplayIntroPreview />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </React.StrictMode>
);

