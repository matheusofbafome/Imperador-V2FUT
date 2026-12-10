// CAL-05: importação ICS somente leitura. Cria ou atualiza cópias locais pelo UID; nunca escreve na origem.
import { useState } from 'react';
import { Button, DialogModal, FileField, TextField } from '@imperador/interface-engine/controls';
import type { CalendarImportPreview } from '@imperador/contracts';
import { messageOf, request } from '../api';
import { useApp } from '../state';

const MAX_BYTES = 1_000_000;

export function CalendarImport({ onClose }: { onClose(): void }) {
  const { scope, save, blocked, session } = useApp();
  const [name, setName] = useState('');
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [preview, setPreview] = useState<CalendarImportPreview | null>(null);
  const [applied, setApplied] = useState<CalendarImportPreview | null>(null);
  async function pick(selected: File | null) {
    setError('');
    setDone(false);
    setPreview(null);
    setApplied(null);
    if (!selected) return setFile(null);
    if (selected.size > MAX_BYTES) return setError('O arquivo passa de 1 MB.');
    const content = await selected.text();
    if (!content.includes('BEGIN:VCALENDAR')) return setError('Este arquivo não parece um calendário ICS.');
    setFile({ name: selected.name, content });
    if (!name) setName(selected.name.replace(/\.ics$/i, ''));
  }
  const command = () =>
    ({ type: 'calendarImport.ics', scope, content: file?.content ?? '', calendarName: name.trim() || null }) as const;
  async function loadPreview() {
    if (!file) return null;
    return request<CalendarImportPreview>(`/api/v1/calendar-imports/ics/preview?scope=${scope}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
      body: JSON.stringify({ content: file.content }),
    });
  }
  async function showPreview() {
    setError('');
    setApplied(null);
    try {
      setPreview(await loadPreview());
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function run() {
    if (!file || !preview) return;
    setError('');
    try {
      if (await save(command())) {
        setApplied(preview);
        setDone(true);
        // Nova prévia: o que acabou de entrar passa a contar como duplicado se o arquivo for reimportado.
        setPreview(await loadPreview());
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <DialogModal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Importar calendário (ICS)"
      description="Leitura segura: os compromissos entram como cópias locais identificadas pela origem. Nada é alterado ou apagado no calendário de origem, e reimportar não duplica."
    >
      <div className="record-form">
        <FileField label="Escolher arquivo .ics" accept=".ics,text/calendar" fileName={file?.name} onSelect={(f) => void pick(f)} />
        <label htmlFor="import-name">Nome do calendário · opcional</label>
        <TextField id="import-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <p className="field-help">
          Itens que sumirem do arquivo ao reimportar com o mesmo nome são apenas marcados; a cópia local fica até você excluir.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {preview && (
          <p role="status">
            {applied ? 'Se reimportar agora' : 'Prévia (nada foi gravado)'}: {preview.created} novo(s) · {preview.updated} a atualizar ·{' '}
            {preview.unchanged} duplicado(s) · {preview.skipped.length} ignorado(s).
          </p>
        )}
        {preview && preview.skipped.length > 0 && (
          <ul className="field-help">
            {preview.skipped.slice(0, 10).map((item, index) => (
              <li key={`${item.uid ?? 'sem-uid'}-${index}`}>{item.reason}</li>
            ))}
          </ul>
        )}
        {done && applied && (
          <p role="status">
            Importação concluída: {applied.created} criado(s), {applied.updated} atualizado(s), {applied.unchanged} duplicado(s) mantido(s),{' '}
            {applied.skipped.length} ignorado(s). Os compromissos aparecem no calendário.
          </p>
        )}
        <div className="actions">
          {!preview || done ? (
            <Button variant="primary" disabled={!file || done} onClick={() => void showPreview()}>
              Ver prévia
            </Button>
          ) : (
            <Button variant="primary" disabled={blocked(command() as never)} onClick={() => void run()}>
              Confirmar importação
            </Button>
          )}
          <Button onClick={onClose}>{done ? 'Fechar' : 'Cancelar'}</Button>
        </div>
      </div>
    </DialogModal>
  );
}
