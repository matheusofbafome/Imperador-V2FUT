import { Link } from 'wouter';
import { Crosshair } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="c-empty" style={{ marginTop: 40, padding: 40 }} data-testid="status-not-found">
      <Crosshair size={22} />
      <strong>Fora do radar</strong>
      <p>Esta rota não existe no Cockpit V1.1.</p>
      <Link href="/" className="c-primary" data-testid="link-home">Voltar ao Início</Link>
    </div>
  );
}
