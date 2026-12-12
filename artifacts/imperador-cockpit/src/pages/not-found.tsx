import { Link } from 'wouter';
import { Crosshair } from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';

export default function NotFound() {
  return (
    <div
      className="mx-auto mt-10 flex max-w-lg flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card/60 px-8 py-12 text-center"
      data-testid="status-not-found"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-muted/60 text-primary">
        <Crosshair className="h-5 w-5" />
      </div>
      <h1 className="text-lg font-semibold tracking-tight text-foreground">Fora do radar</h1>
      <p className="text-sm text-muted-foreground">Esta rota não existe no Cockpit V2.1.</p>
      <Button asChild className="mt-2" data-testid="link-home">
        <Link href="/">Voltar ao Início</Link>
      </Button>
    </div>
  );
}
