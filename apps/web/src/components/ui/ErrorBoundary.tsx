import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || "Đã xảy ra lỗi không mong muốn",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Global ErrorBoundary]", error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[70vh] w-full bg-cream-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface border border-cream-200 rounded-2xl p-6 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-terracotta-50 border border-terracotta-600/20 text-terracotta-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-espresso-900">
              {this.props.fallbackTitle ??
                "Giao diện vừa gặp sự cố ngoài ý muốn"}
            </h2>
            <p className="text-xs text-espresso-500 leading-relaxed">
              Dữ liệu trên máy chủ vẫn được bảo toàn. Bạn có thể thử khôi phục
              lại phân hệ hoặc quay về màn hình POS bán hàng.
            </p>
          </div>

          {this.state.errorMessage && (
            <div className="p-2.5 rounded-xl bg-cream-50 border border-cream-200 text-[11px] font-mono text-espresso-600 break-words text-left">
              {this.state.errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-800 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Thử lại
            </button>
            <button
              type="button"
              onClick={() => window.location.assign("/pos")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              Về POS Bán hàng
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-cream-200 hover:bg-cream-50 text-espresso-600 text-xs font-semibold cursor-pointer"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      </div>
    );
  }
}
