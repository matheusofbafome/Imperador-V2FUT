// EST-24: exportar e importar flashcards (JSON do Imperador ou TSV estilo Anki).
import { useState } from 'react';
import type { StudyPage, StudyReview } from '@imperador/contracts';
import { exportFlashcardsJson, exportFlashcardsTsv, parseFlashcards } from '@imperador/domain';
import { Button, TextAreaField } from '@imperador/interface-engine/controls';
import { Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { messageOf, request } from '../api';
import { PageTitle } from '../ui';
import { SubjectField, studyPath, today } from './shared';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
export function CardsTransfer() {
  const { scope, state, save, busy, pending, blocked } = useApp();
  const [subjectId, setSubjectId] = useState(''),
    [text, setText] = useState(''),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  async function all(): Promise<StudyReview[]> {
    const out: StudyReview[] = [];
    let cursor: string | null = null;
    do {
      const page: StudyPage<StudyReview> = await request(
        studyPath('reviews', scope, { status: 'active', pageSize: 100, cursor }),
      );
      out.push(...page.items);
      cursor = page.nextCursor ?? null;
    } while (cursor && out.length < 5000);
    return out;
  }
  async function exportAs(kind: 'json' | 'tsv') {
    setError('');
    try {
      const cards = (await all()).filter((card) => !subjectId || card.subjectId === subjectId);
      const name = (id: string) => state?.subjects.find((item) => item.id === id)?.name ?? '';
      if (kind === 'json')
        download('cartoes-imperador.json', exportFlashcardsJson(cards, name), 'application/json');
      else download('cartoes-imperador.tsv', exportFlashcardsTsv(cards), 'text/tab-separated-values');
      setMessage(`${cards.length} cartão(ões) exportado(s).`);
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function importCards() {
    setError('');
    setMessage('');
    let cards;
    try {
      cards = parseFlashcards(text);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Conteúdo inválido.');
      return;
    }
    let created = 0;
    try {
      for (const card of cards) {
        const result = await save({
          type: 'studyReview.create',
          scope,
          subjectId,
          referenceId: null,
          sessionId: null,
          evaluationId: null,
          mode: 'fsrs',
          title: card.title,
          prompt: card.prompt,
          answer: card.answer,
          plannedDate: today(),
          cardType: card.cardType,
          tags: card.tags,
          origin: 'import',
        });
        if (!result) break;
        created++;
      }
      setMessage(`${created} de ${cards.length} cartão(ões) importado(s) como novos, sem histórico de revisão.`);
      if (created === cards.length) setText('');
    } catch (reason) {
      setError(`${messageOf(reason)} Importados até aqui: ${created} de ${cards.length}.`);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="Estudos / Revisão"
        title="Importar e exportar cartões"
        description="JSON do Imperador ou texto com frente, verso e etiquetas separados por tabulação (compatível com a importação de texto do Anki). Importar cria cartões novos; nenhum histórico é inventado."
      />
      <Surface>
        <SubjectField value={subjectId} onChange={setSubjectId} />
        <div className="actions">
          <Button onClick={() => void exportAs('json')}>Exportar JSON</Button>
          <Button onClick={() => void exportAs('tsv')}>Exportar TSV</Button>
        </div>
        <label>
          Cartões para importar (escolha a matéria acima)
          <TextAreaField rows={8} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <div className="actions">
          <Button
            variant="primary"
            disabled={!text.trim() || !subjectId || blocked({ type: 'studyReview.create', scope, subjectId })}
            onClick={() => void importCards()}
          >
            Importar cartões
          </Button>
        </div>
        {message && <p role="status">{message}</p>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </Surface>
    </>
  );
}
