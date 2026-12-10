// G5 — Código QR do cadastro TOTP gerado localmente (pacote `qrcode`, sem rede): a matriz vira um SVG
// desenhado pelo React (sem innerHTML). A chave digitável continua ao lado, para quem não usa câmera.
import { useMemo } from 'react';
import QRCode from 'qrcode';

export function TotpQr({ uri }: { uri: string }) {
  const matrix = useMemo(() => {
    try {
      const { modules } = QRCode.create(uri, { errorCorrectionLevel: 'M' });
      const cells: string[] = [];
      for (let row = 0; row < modules.size; row += 1)
        for (let col = 0; col < modules.size; col += 1)
          if (modules.get(row, col)) cells.push(`M${col + 4} ${row + 4}h1v1h-1z`);
      return { size: modules.size + 8, path: cells.join('') };
    } catch {
      return null;
    }
  }, [uri]);
  if (!matrix) return <p className="field-help">Não foi possível gerar o código QR; use a chave abaixo.</p>;
  return (
    <svg
      className="auth-qr"
      data-testid="mfa-qr"
      role="img"
      aria-label="Código QR para cadastrar o segundo fator no aplicativo autenticador"
      viewBox={`0 0 ${matrix.size} ${matrix.size}`}
      width={192}
      height={192}
      shapeRendering="crispEdges"
    >
      <rect className="auth-qr-bg" width={matrix.size} height={matrix.size} />
      <path className="auth-qr-cells" d={matrix.path} />
    </svg>
  );
}
