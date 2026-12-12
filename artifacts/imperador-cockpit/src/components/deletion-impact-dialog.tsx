import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Archive, Link2Off, Trash2 } from "lucide-react";
import type {
  DeletionImpactEntity,
  DeletionImpactPreview,
  Scope,
} from "@imperador/contracts";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Badge } from "@workspace/imperador-design-system/components/ui/badge";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Checkbox } from "@workspace/imperador-design-system/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/imperador-design-system/components/ui/dialog";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Label } from "@workspace/imperador-design-system/components/ui/label";
import { Separator } from "@workspace/imperador-design-system/components/ui/separator";
import { ErrorState } from "@/components/kit";
import { request } from "@/lib/v1-api";

const ENTITY_LABELS: Record<DeletionImpactEntity, string> = {
  task: "tarefa",
  project: "projeto",
  subject: "matéria",
  curriculum: "cronograma",
  studyActivity: "aula",
};

export interface DeletionImpactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: Scope;
  entity: DeletionImpactEntity;
  entityId: string | null;
  onArchive?: (preview: DeletionImpactPreview) => Promise<void> | void;
  onConfirmDelete: (
    preview: DeletionImpactPreview,
    confirmName: string,
  ) => Promise<void> | void;
  busy?: boolean;
  error?: unknown;
}

export function DeletionImpactDialog({
  open,
  onOpenChange,
  scope,
  entity,
  entityId,
  onArchive,
  onConfirmDelete,
  busy = false,
  error,
}: DeletionImpactDialogProps) {
  const [ackCascade, setAckCascade] = useState(false);
  const [typedName, setTypedName] = useState("");
  const wasOpen = useRef(open);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  if (open && !wasOpen.current) {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }
  wasOpen.current = open;

  useEffect(() => {
    if (open) {
      setAckCascade(false);
      setTypedName("");
    }
  }, [open, entity, entityId]);

  const previewQ = useQuery({
    queryKey: ["v1", "deletion-impact", scope, entity, entityId],
    queryFn: () =>
      request<DeletionImpactPreview>(
        `/api/v1/deletion-impact?scope=${encodeURIComponent(scope)}&entity=${encodeURIComponent(entity)}&id=${encodeURIComponent(entityId!)}`,
      ),
    enabled: open && Boolean(entityId),
    staleTime: 0,
    gcTime: 0,
  });

  const preview = previewQ.data;
  const label = ENTITY_LABELS[entity];

  const nameMatches =
    !preview?.requiresNameConfirm ||
    typedName.trim().toLocaleLowerCase("pt") ===
      preview.title.trim().toLocaleLowerCase("pt");
  const cascadeConfirmed = !preview?.requiresCascade || ackCascade;
  const canConfirm =
    Boolean(preview) &&
    preview!.blockers.length === 0 &&
    preview!.canDeleteCascade &&
    cascadeConfirmed &&
    nameMatches &&
    !busy;

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        className="sm:max-w-lg"
        data-testid="deletion-impact-dialog"
        onCloseAutoFocus={(event) => {
          const returnFocus = returnFocusRef.current;
          if (returnFocus?.isConnected) {
            event.preventDefault();
            returnFocus.focus({ preventScroll: true });
          }
          returnFocusRef.current = null;
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Trash2 className="h-4 w-4 text-destructive" />
            Excluir {label} para a Lixeira
          </DialogTitle>
          <DialogDescription>
            {preview
              ? `Revise o impacto antes de enviar "${preview.title}" para a Lixeira.`
              : `Verificando os vínculos desta ${label} antes de excluir…`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {previewQ.isLoading ? (
            <p className="text-xs text-muted-foreground">
              Calculando registros vinculados…
            </p>
          ) : previewQ.isError ? (
            <ErrorState
              error={previewQ.error}
              onRetry={() => void previewQ.refetch()}
            />
          ) : preview ? (
            <>
              {preview.blockers.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="space-y-1 text-xs">
                    {preview.blockers.map((b) => (
                      <p key={b}>{b}</p>
                    ))}
                  </AlertDescription>
                </Alert>
              ) : null}

              {preview.impacts.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    Registros vinculados que serão afetados:
                  </p>
                  <div className="divide-y divide-border rounded-lg border border-border bg-muted/30">
                    {preview.impacts.map((item) => (
                      <div
                        key={item.kind}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        data-testid={`impact-row-${item.kind}`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {item.effect === "unlink" ? (
                            <Link2Off className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5 shrink-0 text-destructive" />
                          )}
                          <span className="text-foreground break-words">
                            {item.label}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge
                            variant={
                              item.effect === "delete" ? "destructive" : "secondary"
                            }
                            className="font-mono text-[11px] tabular-nums"
                          >
                            {item.count}
                          </Badge>
                          <span className="text-[11px] text-muted-foreground">
                            {item.effect === "delete" ? "Lixeira" : "Desvincular"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : preview.blockers.length === 0 ? (
                <p className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                  Nenhum vínculo dependente encontrado. O registro será movido para a
                  Lixeira e poderá ser restaurado em Configurações → Portabilidade e
                  Lixeira.
                </p>
              ) : null}

              {preview.warnings.length > 0 ? (
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="space-y-1 text-xs">
                    {preview.warnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                  </AlertDescription>
                </Alert>
              ) : null}

              {preview.blockers.length === 0 &&
              (preview.requiresCascade || preview.requiresNameConfirm) ? (
                <>
                  <Separator />
                  <div className="space-y-3">
                    {preview.requiresCascade ? (
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs text-foreground">
                        <Checkbox
                          checked={ackCascade}
                          onCheckedChange={(checked) =>
                            setAckCascade(Boolean(checked))
                          }
                          data-testid="checkbox-confirm-cascade"
                          className="mt-0.5"
                        />
                        <span>
                          Confirmo que desejo enviar este registro e os itens
                          vinculados listados acima para a Lixeira (ou desvinculá-los
                          conforme indicado).
                        </span>
                      </label>
                    ) : null}

                    {preview.requiresNameConfirm ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="delete-confirm-name" className="text-xs">
                          Digite{" "}
                          <span className="font-semibold text-foreground">
                            {preview.title}
                          </span>{" "}
                          para confirmar:
                        </Label>
                        <Input
                          id="delete-confirm-name"
                          value={typedName}
                          onChange={(e) => setTypedName(e.target.value)}
                          placeholder={preview.title}
                          autoComplete="off"
                          data-testid="input-delete-confirm-name"
                        />
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}
            </>
          ) : null}

          {error ? (
            <ErrorState error={error} onRetry={() => void previewQ.refetch()} />
          ) : null}
        </div>

        <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {preview?.canArchive && !preview.archived && onArchive ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void onArchive(preview)}
                data-testid="button-archive-instead"
              >
                <Archive className="h-3.5 w-3.5" />
                Arquivar em vez de excluir
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={!canConfirm}
              onClick={() =>
                preview && void onConfirmDelete(preview, typedName.trim())
              }
              data-testid="button-confirm-impact-delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {preview?.requiresCascade
                ? "Excluir em cascata"
                : "Excluir para a Lixeira"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
