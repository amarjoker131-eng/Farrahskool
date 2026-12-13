import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'خطأ غير متوقع' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-6"
        >
          <div className="max-w-md w-full rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4 shadow-lg">
            <h1 className="font-display text-xl font-extrabold text-rose-600 dark:text-rose-400">
              حدث خلل أثناء تشغيل التطبيق
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              يمكنك إعادة تحميل الصفحة أو إعادة ضبط البيانات المؤقتة للمتابعة.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700"
              >
                إعادة التحميل
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('smart-revision-farah-v1');
                  } catch {
                    // ignore storage errors
                  }
                  window.location.reload();
                }}
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إعادة ضبط البيانات
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const isCapacitorNative =
  typeof window !== 'undefined' &&
  Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (isCapacitorNative || import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        registrations.forEach((registration) => {
          void registration.unregister();
        });
      })
      .catch(() => {});
  } else {
    try {
      registerSW({
        immediate: true,
        onRegisterError() {
          // Ignore service worker registration errors silently
        },
      });
    } catch {
      // Ignore registration failure
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
