import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  /** 变化时自动复位（通常传当前路由 pathname） */
  resetKey?: string;
}

interface State {
  error: Error | null;
}

/**
 * RouteErrorBoundary — 单个页面渲染出错时只降级当前页面，保留侧栏与导航可用，
 * 并提供「重试」与「刷新页面」两种恢复方式，避免整站白屏。
 */
export default class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[RouteErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex min-h-[60vh] items-center justify-center px-6 py-16">
        <div className="w-full max-w-[420px] text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--danger-soft)] text-danger">
            <AlertTriangle size={22} />
          </div>
          <h2 className="mt-5 text-[18px] font-semibold text-1">这个页面暂时无法显示</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-2">
            加载数据时出现了异常，其他页面不受影响。你可以重试，或稍后再来。
          </p>
          <p className="mx-auto mt-3 max-w-[360px] truncate rounded-lg bg-[var(--bg-1)] px-3 py-1.5 font-mono text-[12px] text-3">
            {this.state.error.message || 'Unknown error'}
          </p>
          <div className="mt-6 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="xvi-btn-primary h-9 px-4 text-[14px]"
            >
              <RotateCw size={14} /> 重试
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="xvi-btn-ghost h-9 px-4 text-[14px]"
            >
              刷新页面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
