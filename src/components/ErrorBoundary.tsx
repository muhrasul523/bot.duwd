import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan yang tidak terduga pada tampilan.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center p-6 bg-[#f6f8fc]">
          <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-6 shadow-sm text-center">
            <h1 className="text-lg font-bold text-slate-900">Terjadi Kendala Tampilan</h1>
            <p className="mt-2 text-sm text-slate-600">
              Aplikasi mengalami gangguan sementara. Silakan muat ulang halaman untuk melanjutkan.
            </p>
            {this.state.errorMessage && (
              <p className="mt-3 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 font-mono text-xs text-rose-700 break-words text-left">
                {this.state.errorMessage}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-5 inline-flex items-center justify-center min-h-[42px] px-5 py-2.5 rounded-xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] cursor-pointer"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
