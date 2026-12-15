import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { ImperadorMark } from '@workspace/imperador-design-system/components/imperador-logo';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@workspace/imperador-design-system/components/ui/card';

export interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  /** Changing this clears a caught error. Pass the route to recover on navigation. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  if (typeof value === 'string') {
    return new Error(value);
  }
  try {
    return new Error(JSON.stringify(value));
  } catch {
    return new Error(String(value));
  }
}

function DefaultFallback({ error, resetError }: ErrorFallbackProps) {
  return (
    <div
      className="flex min-h-[60vh] w-full items-center justify-center bg-background p-6 text-foreground"
      role="alert"
      data-testid="status-error-boundary"
    >
      <Card className="w-full max-w-lg border-border bg-card shadow-sm">
        <CardHeader className="flex flex-row items-start gap-3.5 space-y-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2">
              <ImperadorMark size={16} />
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                Interrupção inesperada
              </span>
            </div>
            <CardTitle className="text-base font-semibold text-foreground">
              Algo deu errado nesta tela
            </CardTitle>
            <CardDescription className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Esta parte do cockpit encontrou um erro, mas o restante da sessão
              continua protegido e disponível.
            </CardDescription>
          </div>
        </CardHeader>

        {import.meta.env.DEV ? (
          <CardContent className="pt-0">
            <pre className="max-h-48 overflow-auto rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs text-foreground">
              {error.message || String(error)}
            </pre>
          </CardContent>
        ) : null}

        <CardFooter className="flex items-center justify-end gap-2 border-t border-border/70 pt-4">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={resetError}
            data-testid="button-error-boundary-retry"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Tentar novamente
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: toError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      'ErrorBoundary caught an error:',
      toError(error),
      info.componentStack,
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.error !== null &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.resetError();
    }
  }

  resetError = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    const Fallback = this.props.FallbackComponent ?? DefaultFallback;
    return <Fallback error={error} resetError={this.resetError} />;
  }
}
