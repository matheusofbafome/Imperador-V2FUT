// BIB-02/04/08 — anotações, conexões (com backlinks) e compartilhamento explícito de uma fonte.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { KnowledgeConnectionKind, KnowledgeEntry } from '@imperador/contracts';
import { Button, CheckboxField, SelectField, TextAreaField } from '@imperador/interface-engine/controls';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import { useEnvironmentRead } from './shared';

const kindLabels: Record<KnowledgeConnectionKind, string> = {
  reference: 'Outra fonte',
  project: 'Projeto',
  task: 'Tarefa',
  subject: 'Matéria',
  study_session: 'Sessão de estudo',
  study_material: 'Material',
  study_curriculum: 'Currículo',
  study_activity: 'Atividade',
  study_review: 'Revisão',
};
const routes: Partial<Record<KnowledgeConnectionKind, string>> = {
  reference: '/conhecimento/biblioteca',
  project: '/projetos',
  task: '/tarefas',
  subject: '/estudos/materias',
};

export function SourceNotes({ entry, refresh }: { entry: KnowledgeEntry; refresh: () => void }) {
  const { scope, state, save, busy, pending, blocked: isBlocked } = useApp();
  const id = entry.reference.id;
  const archived = Boolean(entry.reference.archivedAt);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [kind, setKind] = useState<KnowledgeConnectionKind>('project');
  const [target, setTarget] = useState('');
  const [anchor, setAnchor] = useState('');
  const [includeBody, setIncludeBody] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const blocked = isBlocked({ type: 'knowledge.annotation.save', scope, referenceId: id }) || archived;
  const others = useEnvironmentRead<{ items: Array<{ id: string; title: string }> }>(
    kind === 'reference' ? `/api/v1/knowledge?scope=${scope}&status=active&kind=all&page=1&pageSize=50` : null,
  );
  const options =
    kind === 'project'
      ? (state?.projects ?? []).filter((p) => !p.archivedAt).map((p) => ({ value: p.id, label: p.name }))
      : kind === 'task'
        ? (state?.tasks ?? []).filter((t) => !t.archivedAt).slice(0, 200).map((t) => ({ value: t.id, label: t.title }))
        : kind === 'subject'
          ? (state?.subjects ?? []).map((s) => ({ value: s.id, label: s.name }))
          : kind === 'reference'
            ? (others.data?.items ?? []).filter((r) => r.id !== id).map((r) => ({ value: r.id, label: r.title }))
            : [];
  const other = scope === 'pessoal' ? 'profissional' : 'pessoal';

  async function run(command: Record<string, unknown>, after?: () => void) {
    setError('');
    try {
      const result = await save({ ...command, scope } as never);
      if (result) {
        after?.();
        refresh();
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  function addNote() {
    // Texto selecionado na página vira destaque; sem seleção, é uma nota livre.
    const selected = window.getSelection()?.toString().trim().slice(0, 1000) ?? '';
    void run(
      {
        type: 'knowledge.annotation.save',
        referenceId: id,
        annotationId: null,
        expectedVersion: 0,
        fileId: null,
        kind: selected ? 'highlight' : 'note',
        page: null,
        start: null,
        end: null,
        quote: selected,
        note,
      },
      () => setNote(''),
    );
  }
  return (
    <>
      <section aria-label="Anotações">
        <h3>Anotações</h3>
        {entry.annotations?.length ? (
          <ul className="task-relations">
            {entry.annotations.map((item) => (
              <li key={item.id}>
                <span className="prose">
                  {item.kind === 'highlight' ? 'Destaque' : 'Nota'}
                  {item.quote ? `: “${item.quote}”` : ''}
                  {item.note ? ` — ${item.note}` : ''}
                </span>
                <Button
                  size="compact"
                  variant="text"
                  disabled={blocked}
                  onClick={() =>
                    void run({ type: 'knowledge.annotation.delete', referenceId: id, annotationId: item.id, expectedVersion: item.version })
                  }
                >
                  Remover anotação
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-help">Nenhuma anotação ainda.</p>
        )}
        <label htmlFor="source-note">Nova anotação</label>
        <TextAreaField id="source-note" rows={2} maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)} />
        <p className="field-help">Selecione um trecho do texto acima antes de salvar para registrar um destaque.</p>
        <div className="form-actions">
          <Button size="compact" disabled={blocked} onClick={addNote}>
            Salvar anotação
          </Button>
        </div>
      </section>
      <section aria-label="Conexões">
        <h3>Conexões</h3>
        {entry.connections?.length ? (
          <ul className="task-relations">
            {entry.connections.map((item) => (
              <li key={item.id}>
                <span>
                  {kindLabels[item.targetKind]}:{' '}
                  {item.targetTitle === null ? (
                    'registro indisponível'
                  ) : routes[item.targetKind] ? (
                    <Link to={`${routes[item.targetKind]}/${item.targetId}`}>{item.targetTitle}</Link>
                  ) : (
                    item.targetTitle
                  )}
                  {item.label ? ` · ${item.label}` : ''}
                </span>
                <Button
                  size="compact"
                  variant="text"
                  disabled={blocked}
                  onClick={() => void run({ type: 'knowledge.disconnect', referenceId: id, connectionId: item.id, expectedVersion: item.version })}
                >
                  Remover conexão
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-help">Sem conexões. Elas apontam por identidade e sobrevivem a mudanças de título.</p>
        )}
        {entry.backlinks?.length ? (
          <>
            <h4>Mencionada por</h4>
            <ul className="task-relations">
              {entry.backlinks.map((item) => (
                <li key={item.connectionId}>
                  <Link to={`/conhecimento/biblioteca/${item.fromReferenceId}`}>{item.fromTitle}</Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <label htmlFor="source-connect-kind">Conectar a</label>
        <SelectField
          id="source-connect-kind"
          value={kind}
          onValueChange={(value) => {
            setKind(value as KnowledgeConnectionKind);
            setTarget('');
          }}
          options={(['project', 'task', 'subject', 'reference'] as const).map((value) => ({ value, label: kindLabels[value] }))}
        />
        <label htmlFor="source-connect-target">Registro</label>
        <SelectField id="source-connect-target" value={target} onValueChange={setTarget} placeholder="Escolha" options={options} />
        {entry.annotations?.length ? (
          <>
            <label htmlFor="source-connect-anchor">Ancorar em uma anotação (opcional)</label>
            <SelectField
              id="source-connect-anchor"
              value={anchor}
              onValueChange={setAnchor}
              placeholder="Fonte inteira"
              options={entry.annotations.map((a) => ({ value: a.id, label: (a.quote || a.note).slice(0, 60) }))}
            />
          </>
        ) : null}
        <div className="form-actions">
          <Button
            size="compact"
            disabled={blocked || !target}
            onClick={() =>
              void run(
                { type: 'knowledge.connect', referenceId: id, targetKind: kind, targetId: target, anchorId: anchor || null, label: '' },
                () => {
                  setTarget('');
                  setAnchor('');
                },
              )
            }
          >
            Conectar
          </Button>
        </div>
      </section>
      <section aria-label="Compartilhar entre âmbitos">
        <h3>Compartilhar com o âmbito {other === 'pessoal' ? 'Pessoal' : 'Profissional'}</h3>
        <p className="field-help">
          Cria uma cópia independente no outro âmbito, somente com a sua confirmação. Nada é transferido automaticamente e a cópia não herda a permissão da Atena.
        </p>
        <CheckboxField label="Incluir o conteúdo selecionado (texto)" checked={includeBody} onCheckedChange={(value) => setIncludeBody(value === true)} />
        <CheckboxField label="Confirmo que este conteúdo pode ir para o outro âmbito" checked={confirm} onCheckedChange={(value) => setConfirm(value === true)} />
        <div className="form-actions">
          <Button
            size="compact"
            disabled={blocked || !confirm}
            onClick={() =>
              void run({ type: 'knowledge.share', referenceId: id, destinationScope: other, includeBody, confirm: true }, () => setConfirm(false))
            }
          >
            Compartilhar uma cópia
          </Button>
        </div>
      </section>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** BIB-05: captura rápida na lista. Um endereço vira fonte com metadados sugeridos; qualquer outro texto vira fonte de texto sem classificação. */
export function SourceQuickCapture({ onDone }: { onDone: () => void }) {
  const { scope, session, save, busy, pending, blocked } = useApp();
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  async function capture() {
    const text = value.trim();
    if (!text || !session) return;
    setWorking(true);
    setMessage('');
    try {
      let reference: { title: string; kind: 'url' | 'text'; locator: string; excerpt: string; provenance: string; atenaAllowed: boolean };
      if (/^https?:\/\/\S+$/i.test(text)) {
        const suggestion = await request<{ url: string; title: string; excerpt: string; provenance: string }>(
          `/api/v1/knowledge/capture?scope=${scope}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
            body: JSON.stringify({ url: text }),
          },
          20000,
        );
        reference = { title: suggestion.title, kind: 'url', locator: suggestion.url, excerpt: suggestion.excerpt, provenance: suggestion.provenance, atenaAllowed: false };
      } else {
        const first = text.split('\n')[0].trim().slice(0, 80) || 'Texto avulso';
        reference = { title: first, kind: 'text', locator: 'Texto avulso', excerpt: text.slice(0, 12000), provenance: '', atenaAllowed: false };
      }
      const result = await save({
        type: 'knowledge.create',
        scope,
        reference,
        details: { body: reference.kind === 'text' ? text.slice(0, 100000) : '', course: '', module: '', tags: [], reviewState: 'current' },
        document: false,
      } as never);
      if (result) {
        setValue('');
        setMessage('Fonte registrada. Classifique depois, se quiser.');
        onDone();
      }
    } catch (reason) {
      setMessage(messageOf(reason));
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <label htmlFor="knowledge-quick-capture">Colar endereço ou texto</label>
      <TextAreaField id="knowledge-quick-capture" rows={2} maxLength={100000} value={value} onChange={(event) => setValue(event.target.value)} />
      <div className="form-actions">
        <Button size="compact" disabled={working || blocked({ type: 'knowledge.create', scope }) || !value.trim()} onClick={() => void capture()}>
          Guardar na biblioteca
        </Button>
      </div>
      {message && (
        <p className="field-help" role="status">
          {message}
        </p>
      )}
    </>
  );
}
