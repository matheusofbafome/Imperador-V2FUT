import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CommandResult,
  LibraryFile,
  LibraryFileList,
  LibraryFilePage,
  LibraryFileSearch,
} from '@imperador/contracts';
import { Button, FileField, TextField } from '@imperador/interface-engine/controls';
import { EmptyState } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { dateTime } from '../ui';
import { messageOf, request, RequestError } from '../api';

/**
 * G3 — arquivos privados da fonte: envio pelo primitivo FileField, lista, lixeira com prazo e leitor
 * (PDF em canvas via pdfjs, texto extraído, imagem). Download sempre autenticado e sem execução de HTML/SVG.
 */
const typeLabel: Record<LibraryFile['mediaType'], string> = {
  'application/pdf': 'PDF',
  'text/plain': 'Texto',
  'text/markdown': 'Markdown',
  'image/png': 'Imagem PNG',
  'image/jpeg': 'Imagem JPEG',
  'image/webp': 'Imagem WebP',
  'image/gif': 'Imagem GIF',
};
const extractionLabel: Record<LibraryFile['extraction'], string> = {
  text: 'texto pesquisável',
  truncated: 'texto pesquisável parcial (acima do teto)',
  empty: 'sem camada de texto (OCR não disponível)',
  failed: 'texto não extraído',
  not_applicable: 'sem texto',
};
const ACCEPT = '.pdf,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp,.gif,application/pdf,text/plain,text/markdown,image/png,image/jpeg,image/webp,image/gif';
export const sizeLabel = (bytes: number) =>
  bytes >= 1048576
    ? `${String(Math.round((bytes / 1048576) * 10) / 10).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} kB`;

export function SourceFiles({ referenceId, archived }: { referenceId: string; archived: boolean }) {
  const { scope, session, save, busy, pending, blocked } = useApp();
  const [list, setList] = useState<LibraryFileList | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<{ file: File; key: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const base = `/api/v1/knowledge/${referenceId}/files`;
  const load = useCallback(async () => {
    try {
      setList(await request<LibraryFileList>(`${base}?scope=${scope}`));
    } catch (reason) {
      setError(messageOf(reason));
    }
  }, [base, scope]);
  useEffect(() => {
    void load();
  }, [load]);
  function choose(file: File | null) {
    setError('');
    if (!file) return setSelected(null);
    if (list && file.size > list.limits.maxFileBytes)
      return setError(`O arquivo tem ${sizeLabel(file.size)}; o limite é ${sizeLabel(list.limits.maxFileBytes)}.`);
    // A chave acompanha a seleção: reenviar após resposta perdida recupera o mesmo recibo.
    setSelected({ file, key: crypto.randomUUID() });
  }
  async function upload() {
    if (!selected || !session) return;
    setUploading(true);
    setError('');
    try {
      await request<CommandResult>(
        `${base}?scope=${scope}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'Idempotency-Key': selected.key,
            'X-CSRF-Token': session.csrfToken,
            'X-File-Name': encodeURIComponent(selected.file.name),
          },
          body: await selected.file.arrayBuffer(),
        },
        60_000,
      );
      setSelected(null);
      await load();
    } catch (reason) {
      setError(
        reason instanceof RequestError && reason.status >= 500 && reason.status !== 503
          ? 'O servidor não confirmou o envio. Envie de novo o mesmo arquivo: a operação não será duplicada.'
          : messageOf(reason),
      );
    } finally {
      setUploading(false);
    }
  }
  async function move(file: LibraryFile, action: 'trash' | 'restore') {
    setError('');
    try {
      const result = await save(
        { type: action === 'trash' ? 'knowledge.file.trash' : 'knowledge.file.restore', scope, referenceId, fileId: file.id, expectedVersion: file.version },
        undefined,
        { quiet: true },
      );
      if (result) {
        if (open === file.id) setOpen(null);
        await load();
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  if (!list) return error ? <p className="form-error" role="alert">{error}</p> : <p className="field-help">Carregando arquivos…</p>;
  const active = list.items.filter((item) => !item.trashedAt);
  const trashed = list.items.filter((item) => item.trashedAt);
  const current = list.items.find((item) => item.id === open) ?? null;
  const disabled = blocked({ type: 'knowledge.file.trash', scope, referenceId }) || uploading;
  return (
    <div className="knowledge-files">
      {!list.storageAvailable ? (
        <p className="field-help">O armazenamento de arquivos privados não está configurado neste servidor.</p>
      ) : archived ? (
        <p className="field-help">Restaure a fonte para enviar ou remover arquivos.</p>
      ) : (
        <div className="knowledge-files-upload">
          <FileField label="Selecionar arquivo" accept={ACCEPT} fileName={selected?.file.name} disabled={disabled} onSelect={choose} />
          <Button size="compact" disabled={!selected || disabled} onClick={() => void upload()}>
            {uploading ? 'Enviando…' : 'Enviar arquivo'}
          </Button>
          <p className="field-help">
            PDF, texto/Markdown (UTF-8) ou imagem PNG, JPEG, WebP e GIF; até {sizeLabel(list.limits.maxFileBytes)} por arquivo.
            Em uso: {sizeLabel(list.limits.usedBytes)} de {sizeLabel(list.limits.quotaBytes)}. O tipo é conferido pelo conteúdo.
          </p>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!active.length && !trashed.length ? (
        <EmptyState title="Nenhum arquivo nesta fonte" description="Arquivos enviados ficam privados neste servidor, vinculados a esta fonte." />
      ) : (
        <ul className="knowledge-files-list">
          {active.map((item) => (
            <li key={item.id}>
              <span className="knowledge-file-name">{item.name}</span>
              <span className="field-help">
                {typeLabel[item.mediaType]} · {sizeLabel(item.sizeBytes)}
                {item.pageCount ? ` · ${item.pageCount} ${item.mediaType === 'application/pdf' ? 'página(s)' : 'bloco(s)'}` : ''} ·{' '}
                {extractionLabel[item.extraction]}
                {item.reading.page ? ` · leitura na página ${item.reading.page}` : ''}
              </span>
              <span className="actions">
                <Button size="compact" variant="text" onClick={() => setOpen(open === item.id ? null : item.id)} aria-expanded={open === item.id}>
                  {open === item.id ? 'Fechar' : 'Abrir'}
                </Button>
                {!archived && (
                  <Button size="compact" variant="text" disabled={disabled} onClick={() => void move(item, 'trash')}>
                    Mover para a lixeira
                  </Button>
                )}
              </span>
            </li>
          ))}
          {trashed.map((item) => (
            <li key={item.id} data-trashed="true">
              <span className="knowledge-file-name">{item.name}</span>
              <span className="field-help">Na lixeira · removido definitivamente em {dateTime(item.purgeAfter!)}</span>
              {!archived && (
                <Button size="compact" variant="text" disabled={disabled} onClick={() => void move(item, 'restore')}>
                  Restaurar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {current && !current.trashedAt && <FileReader key={current.id} file={current} base={base} onSaved={() => void load()} />}
    </div>
  );
}

function FileReader({ file, base, onSaved }: { file: LibraryFile; base: string; onSaved(): void }) {
  const { scope, save, busy, pending, blocked } = useApp();
  const pages = file.pageCount ?? 0;
  const [page, setPage] = useState(file.reading.page && file.reading.page <= Math.max(1, pages) ? file.reading.page : 1);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<LibraryFileSearch | null>(null);
  const [focus, setFocus] = useState<string>(file.reading.page ? file.reading.excerpt : '');
  const [image, setImage] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pdf = useRef<{ getPage(n: number): Promise<unknown>; destroy?: () => unknown } | null>(null);
  const [ready, setReady] = useState(false);
  const isPdf = file.mediaType === 'application/pdf';
  const isImage = file.mediaType.startsWith('image/');
  const searchable = file.extraction === 'text' || file.extraction === 'truncated';

  // Bytes autenticados (fetch com a sessão); nada é aberto por navegação nem executado.
  useEffect(() => {
    if (!isPdf && !isImage) return;
    let cancelled = false,
      url: string | null = null,
      task: { promise: Promise<unknown>; destroy(): Promise<void> } | null = null;
    void (async () => {
      try {
        const response = await fetch(`${base}/${file.id}/content?scope=${scope}`, { credentials: 'same-origin' });
        if (!response.ok) throw new RequestError(response.status, 'FILE', 'Não foi possível abrir o arquivo guardado.');
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (cancelled) return;
        if (isImage) {
          url = URL.createObjectURL(new Blob([bytes], { type: file.mediaType }));
          setImage(url);
          return;
        }
        const pdfjs = await import('pdfjs-dist');
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        task = pdfjs.getDocument({ data: bytes, enableXfa: false }) as unknown as typeof task;
        const doc = await task!.promise;
        if (cancelled) return;
        pdf.current = doc as typeof pdf.current;
        setReady(true);
      } catch (reason) {
        if (!cancelled) setError(messageOf(reason));
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      void task?.destroy();
      pdf.current = null;
    };
  }, [base, file.id, file.mediaType, isImage, isPdf, scope]);

  useEffect(() => {
    if (!isPdf || !ready || !pdf.current || !canvas.current) return;
    let cancelled = false;
    let render: { promise: Promise<void>; cancel(): void } | null = null;
    void (async () => {
      const current = (await pdf.current!.getPage(page)) as {
        getViewport(o: { scale: number }): { width: number; height: number };
        render(o: { canvas: HTMLCanvasElement; viewport: unknown }): { promise: Promise<void>; cancel(): void };
      };
      if (cancelled || !canvas.current) return;
      const ratio = window.devicePixelRatio || 1;
      const width = Math.min(canvas.current.parentElement?.clientWidth || 800, 960);
      const unscaled = current.getViewport({ scale: 1 });
      const viewport = current.getViewport({ scale: (width / unscaled.width) * ratio });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      canvas.current.dataset.cssWidth = String(Math.round(viewport.width / ratio));
      render = current.render({ canvas: canvas.current, viewport });
      await render.promise.catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [isPdf, ready, page]);

  useEffect(() => {
    if (!searchable || !pages) return;
    let cancelled = false;
    request<LibraryFilePage>(`${base}/${file.id}/pages/${page}?scope=${scope}`)
      .then((value) => !cancelled && setText(value.content))
      .catch(() => !cancelled && setText(null));
    return () => {
      cancelled = true;
    };
  }, [base, file.id, page, pages, scope, searchable]);

  async function search() {
    setError('');
    try {
      setFound(await request<LibraryFileSearch>(`${base}/${file.id}/search?scope=${scope}&q=${encodeURIComponent(query.trim())}`));
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function keep() {
    setError('');
    const excerpt = (focus && text?.includes(focus.slice(0, 40)) ? focus : (text ?? '').slice(0, 120)).replace(/\s+/g, ' ').trim().slice(0, 280);
    try {
      const result = await save(
        { type: 'knowledge.file.reading', scope, referenceId: file.referenceId, fileId: file.id, expectedReadingVersion: file.reading.version, page, excerpt },
        undefined,
        { quiet: true },
      );
      if (result) onSaved();
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  const go = (next: number) => setPage(Math.min(Math.max(1, next), Math.max(1, pages)));
  return (
    <section className="knowledge-file-reader" aria-label={`Leitor de ${file.name}`}>
      {(isPdf || (searchable && pages > 1)) && (
        <div className="knowledge-reader-toolbar">
          <Button size="compact" variant="text" disabled={page <= 1} onClick={() => go(page - 1)}>
            Página anterior
          </Button>
          <span className="status" aria-live="polite">
            Página {page} de {pages || '—'}
          </span>
          <Button size="compact" variant="text" disabled={page >= pages} onClick={() => go(page + 1)}>
            Próxima página
          </Button>
          {pages > 0 && (
            <Button size="compact" disabled={blocked({ type: 'knowledge.file.reading', scope, referenceId: file.referenceId })} onClick={() => void keep()}>
              Guardar ponto de leitura
            </Button>
          )}
          {file.reading.page && file.reading.page !== page && (
            <Button size="compact" variant="text" onClick={() => go(file.reading.page!)}>
              Voltar à página {file.reading.page}
            </Button>
          )}
        </div>
      )}
      {file.reading.updatedAt && (
        <p className="field-help">
          Ponto guardado em {dateTime(file.reading.updatedAt)} · página {file.reading.page}
          {file.reading.excerpt && ` · “${file.reading.excerpt.slice(0, 80)}…”`}
        </p>
      )}
      {searchable ? (
        <form
          className="knowledge-file-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) void search();
          }}
        >
          <label>
            Buscar no documento
            <TextField value={query} maxLength={200} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <Button size="compact" type="submit" disabled={!query.trim()}>
            Buscar
          </Button>
        </form>
      ) : (
        file.extraction === 'empty' && (
          <p className="field-help">Este PDF não tem camada de texto (provavelmente digitalizado). A busca exige OCR, que não está disponível.</p>
        )
      )}
      {found && (
        <div className="knowledge-file-hits" aria-live="polite">
          <p className="field-help">
            {found.total === 0 ? 'Nenhuma ocorrência.' : `${found.total} ocorrência(s)${found.total > found.hits.length ? `; mostrando ${found.hits.length}` : ''}.`}
          </p>
          <ul>
            {found.hits.map((hit, index) => (
              <li key={`${hit.page}-${hit.offset}-${index}`}>
                <Button
                  size="compact"
                  variant="text"
                  onClick={() => {
                    go(hit.page);
                    setFocus(hit.snippet);
                  }}
                >
                  Página {hit.page}
                </Button>
                <span>{hit.snippet}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {isPdf && (
        <div className="knowledge-pdf-page">
          {!ready && !error && <p className="field-help">Abrindo PDF…</p>}
          <canvas ref={canvas} aria-label={`Página ${page} de ${file.name}`} role="img" />
        </div>
      )}
      {isImage && image && <img className="knowledge-file-image" src={image} alt={file.name} />}
      {!isPdf && !isImage && <div className="knowledge-file-text">{text ?? 'Carregando texto…'}</div>}
      {isPdf && searchable && focus && text && (
        <p className="field-help knowledge-file-focus">Trecho em foco: “{focus.slice(0, 160)}”</p>
      )}
    </section>
  );
}
