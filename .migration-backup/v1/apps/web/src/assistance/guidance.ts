export const guidance = {
  knowledge: {
    label: 'Usar a Biblioteca',
    title: 'Uma fonte, vários vínculos',
    introduction:
      'A Biblioteca guarda a origem e o conteúdo selecionado. Projetos e Estudos apontam para essa mesma fonte.',
    steps: [
      {
        title: 'Encontrar e retomar',
        text: 'Busque por título, curso ou módulo. Guardar ponto de leitura registra uma posição no texto, sem inferir aprendizagem.',
      },
      {
        title: 'Atualizar com conferência',
        text: 'Compare o pacote de fontes e escolha cada mudança. A permissão de uso pela Atena e os vínculos são preservados.',
      },
      {
        title: 'Declarar um documento',
        text: 'Registre a situação e a evidência. Marcar Enviado ou Aceito é uma declaração sua; não executa um envio.',
      },
    ],
    note: 'Texto, fonte e histórico têm funções distintas. Conteúdo importado não autoriza ações.',
  },
  studies: {
    label: 'Organizar estudos',
    title: 'Planejamento, realização e memória',
    introduction:
      'Matérias organizam a aprendizagem. Currículos preservam a sequência e os materiais apontam para a Biblioteca.',
    steps: [
      {
        title: 'Programar',
        text: 'Reserve blocos para atividades pendentes e confira os efeitos antes de aplicar. O realizado permanece intacto.',
      },
      {
        title: 'Registrar',
        text: 'Sessões medem ou registram tempo informado. Relatos descrevem o conteúdo realizado; avaliações guardam resultados e evidências.',
      },
      {
        title: 'Revisar',
        text: 'Escolha o agendamento manual ou a repetição espaçada. A próxima data só muda após uma resposta registrada.',
      },
    ],
    note: 'Encerrar uma sessão não conclui tarefa. Intervalos incertos pedem sua confirmação; silêncio não é falta.',
  },
  structure: {
    label: 'Organizar etapas e marcos',
    title: 'Agrupe ações e reconheça resultados',
    introduction:
      'Etapas organizam as tarefas do projeto. Marcos representam resultados verificáveis.',
    steps: [
      {
        title: 'Vincular uma etapa',
        text: 'Crie a etapa no projeto e escolha o vínculo na Organização da tarefa. Mudar de projeto remove esse vínculo.',
      },
      {
        title: 'Atingir um marco',
        text: 'Defina o critério e registre a evidência antes de marcar Atingido. Isso não conclui as tarefas nem o projeto.',
      },
      {
        title: 'Remover uma etapa',
        text: 'Escolha outra etapa ou Sem etapa para as tarefas. O progresso permanece; se os vínculos mudarem, revise a versão atual antes de confirmar.',
      },
    ],
    note: 'A data do marco é opcional. O prazo de cada tarefa também é opcional.',
  },
  maintenance: {
    label: 'Editar, reorganizar e corrigir registros',
    title: 'Uma alteração no registro original',
    introduction:
      'Gerenciar permite cuidar de um registro existente. Selecionar uma ação apenas abre os campos; a mudança depende do salvamento.',
    steps: [
      {
        title: 'Editar ou reorganizar',
        text: 'Atualize informações, escolha uma posição ou mova a tarefa para outro projeto. A identidade e o progresso continuam vinculados.',
      },
      {
        title: 'Revisar uma mudança externa',
        text: 'Se outra aba alterou o registro, confira os valores atuais. Seus campos editados são preservados; os demais podem acompanhar a versão atual.',
      },
      {
        title: 'Corrigir ou excluir',
        text: 'Corrigir progresso pode recalcular a situação da tarefa. Antes de excluir, confira o efeito apresentado e confirme. Projetos com tarefas exigem resolver os vínculos.',
      },
    ],
    note: 'Uma resposta perdida deve ser recuperada pelo mesmo pedido. Reabrir uma tarefa preserva o histórico e não registra nova execução.',
  },
  overview: {
    label: 'Como o Imperador se organiza',
    title: 'Um objetivo, uma ação, um registro',
    introduction:
      'Os ambientes trabalham sobre os mesmos registros. Você escolhe onde começar e pode voltar ao início a qualquer momento.',
    steps: [
      {
        title: 'Projeto dá direção',
        text: 'Defina o que quer alcançar e como reconhecer o resultado.',
      },
      {
        title: 'Tarefa dá o próximo passo',
        text: 'Crie uma ação avulsa ou vinculada a um projeto. Tarefas reúne as duas formas de execução.',
      },
      {
        title: 'Progresso conta o que aconteceu',
        text: 'Registre um avanço real ou conclua o que terminou. O painel reflete esses registros; não presume trabalho por passagem do tempo.',
      },
    ],
    note: 'Pessoal e Profissional são contextos separados. A seleção na barra superior define os registros que você está consultando.',
  },
  project: {
    label: 'Criar e acompanhar um projeto',
    title: 'Descreva um resultado reconhecível',
    introduction:
      'Um projeto representa um objetivo. Suas tarefas são as ações que ajudam a realizá-lo.',
    steps: [
      {
        title: 'Nome do projeto',
        text: 'Use um nome curto que você reconheça depois. Não precisa incluir todos os passos.',
      },
      {
        title: 'Resultado esperado',
        text: 'Explique o que deverá existir ao final. Se algo ainda não foi decidido, mantenha essa incerteza explícita.',
      },
      {
        title: 'Revisar e criar',
        text: 'Avance pelo objetivo e pela organização opcional. Confira a revisão e salve uma única vez. Depois da confirmação, use Criar tarefa no projeto.',
      },
    ],
    note: 'Concluir todas as tarefas não conclui automaticamente o objetivo. O resultado do projeto continua sob sua decisão.',
  },
  task: {
    label: 'Criar uma tarefa',
    title: 'Escolha uma ação concreta',
    introduction:
      'A tarefa pode ser avulsa ou pertencer a um projeto. Lista, Kanban e Calendário mostram os mesmos registros.',
    steps: [
      {
        title: 'Nome da tarefa',
        text: 'Descreva uma ação que você consiga executar, começando por um verbo quando ajudar.',
      },
      {
        title: 'Projeto',
        text: 'Escolha um projeto ou mantenha Sem projeto. Você pode vincular ou desvincular depois em Gerenciar tarefa.',
      },
      {
        title: 'Situação e filtros',
        text: 'Use Todas, Avulsas ou De projetos, com os filtros de Situação e Projeto. Lista, Kanban e Calendário mantêm o mesmo recorte; Mais filtros reúne busca e prioridade. Trocar visão não altera registros.',
      },
    ],
    note: 'O prazo é opcional: uma tarefa pode começar só com o título. Para uma espera sem data certa, crie um acompanhamento e escolha a frequência de checagem. Mais opções reúne prioridade, estimativa, subtarefa e dependências. Planejamento não registra execução. No guia da Atena, mantenha o vínculo com o projeto criado no percurso.',
  },
  progress: {
    label: 'Registrar progresso ou conclusão',
    title: 'Registre somente o que aconteceu',
    introduction:
      'Um avanço parcial já é um registro útil. Você não precisa concluir a tarefa para mostrar progresso.',
    steps: [
      {
        title: 'Registrar progresso',
        text: 'Descreva o avanço realizado. O registro fica no histórico e a tarefa passa a Em andamento.',
      },
      {
        title: 'Concluir tarefa',
        text: 'Use esta ação quando tiver terminado. Ela exige uma escolha explícita; o guia e o relógio não concluem por você.',
      },
      {
        title: 'Conferir o resultado',
        text: 'O detalhe mostra o histórico. A Home e o projeto apresentam a situação confirmada pelo servidor.',
      },
    ],
    note: 'A origem identifica quem registrou a informação. Uma conclusão registrada pelo Dot não comprova, por si só, execução humana.',
  },
  recovery: {
    label: 'Quando o salvamento não confirma',
    title: 'Confira o mesmo pedido',
    introduction:
      'Uma resposta interrompida não permite afirmar se o registro foi salvo. A barra de recuperação ajuda a resolver essa dúvida.',
    steps: [
      {
        title: 'Consultar confirmação',
        text: 'Procura o recibo da operação original, sem criar um segundo registro.',
      },
      {
        title: 'Reenviar mesmo pedido',
        text: 'Reutiliza a mesma operação. Se ela já foi salva, o servidor devolve a confirmação existente.',
      },
      {
        title: 'Conflito de edição',
        text: 'Se outra aba ou operador alterou o registro, releia a versão atual antes de tentar novamente. Seu rascunho deve ser preservado.',
      },
    ],
    note: 'Só “Salvamento confirmado” representa confirmação do servidor. Abrir esta ajuda não consulta, reenvia nem descarta o pedido.',
  },
  activity: {
    label: 'Entender a atividade e a origem',
    title: 'Veja o que foi realmente salvo',
    introduction:
      'Atividade reúne as alterações confirmadas de Projetos, Tarefas e Progresso no contexto selecionado.',
    steps: [
      {
        title: 'Origem da operação',
        text: 'Você, Atena ou Dot indicam a identidade que realizou a alteração. Essa origem é atribuída pelo servidor.',
      },
      {
        title: 'Mais recentes primeiro',
        text: 'Carregue registros anteriores para consultar o histórico. Atualizar traz as alterações mais recentes sem repetir eventos.',
      },
      {
        title: 'Registros removidos',
        text: 'O evento de exclusão permanece, sem recuperar o conteúdo apagado. Links só aparecem para registros ainda disponíveis.',
      },
    ],
    note: 'O histórico não é uma fila de aprovação. Tentativas rejeitadas ou pedidos sem confirmação não aparecem como alterações salvas.',
  },
} as const;

export type GuidanceTopic = keyof typeof guidance;
export function topicForPath(path: string): GuidanceTopic {
  if (path.startsWith('/conhecimento')) return 'knowledge';
  if (path.startsWith('/estudos')) return 'studies';
  if (/^\/(etapas|marcos)\//.test(path) || /\/(etapas|marcos|etapa)(?:\/|$)/.test(path))
    return 'structure';
  if (path.endsWith('/gerenciar')) return 'maintenance';
  if (path === '/tarefas/nova' || path === '/tarefas') return 'task';
  if (path.startsWith('/tarefas/')) return 'progress';
  if (path.startsWith('/projetos')) return 'project';
  if (path === '/atividade') return 'activity';
  return 'overview';
}
