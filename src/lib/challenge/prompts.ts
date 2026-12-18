export type GenQuiz = { prompt: string; options: { key: string; text: string }[]; correct_key: string; explanation: string }
export type GenDay = { day_index: number; stage: string; narrative: string; quiz: GenQuiz }
export type GeneratedWeek = { title: string; true_diagnosis: string; overview: string; review: string; days: GenDay[] }

const STAGES = ['anamnese', 'exame', 'complementares', 'sintese', 'conduta', 'complicacoes', 'conclusao'] as const
const KEYS = ['A', 'B', 'C', 'D', 'E']

/** Embaralha as alternativas de cada quiz e reatribui as letras, para o gabarito NÃO ficar
 *  sempre em A (viés do modelo). `rng` injetável para teste determinístico. */
export function shuffleWeekAnswers(week: GeneratedWeek, rng: () => number = Math.random): GeneratedWeek {
  const days = week.days.map((d) => {
    const tagged = d.quiz.options.map((o) => ({ text: o.text, correct: o.key === d.quiz.correct_key }))
    for (let i = tagged.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[tagged[i], tagged[j]] = [tagged[j], tagged[i]]
    }
    const options = tagged.map((t, i) => ({ key: KEYS[i], text: t.text }))
    const idx = tagged.findIndex((t) => t.correct)
    return { ...d, quiz: { ...d.quiz, options, correct_key: KEYS[idx >= 0 ? idx : 0] } }
  })
  return { ...week, days }
}

export function buildWeeklyCasePrompt(): string {
  return [
    'Você é um professor de Clínica Médica criando um "caso da semana" para estudantes de nível de RESIDÊNCIA.',
    'Crie UM caso clínico realista de Clínica Médica, com um diagnóstico verdadeiro ÚNICO e fechado',
    '(doença nomeável, não síndrome vaga), e desdobre-o em 7 dias (seg→dom), um quiz por dia.',
    'ESCOLHA DO CASO (importante p/ a dificuldade): prefira um diagnóstico com DIFERENCIAIS PRÓXIMOS e realistas,',
    'que competem de verdade até o dia 4 (ex.: dois diagnósticos separados por um único achado/valor). EVITE doenças de',
    'apresentação óbvia/patognomônica — se o diagnóstico "salta aos olhos" na vinheta, o caso está fácil demais.',
    '- dia 1 anamnese: apresentação/queixa e história; quiz sobre conduzir a anamnese/levantar hipóteses.',
    '- dia 2 exame: achados de exame físico; quiz sobre interpretar o exame/priorizar hipóteses.',
    '- dia 3 complementares: exames pedidos e resultados; quiz sobre interpretar os exames.',
    '- dia 4 sintese: síntese diagnóstica — qual a hipótese principal e o raciocínio que a sustenta; quiz sobre fechar a hipótese.',
    '- dia 5 conduta: quiz sobre a conduta terapêutica correta.',
    '- dia 6 complicacoes: complicações possíveis e prognóstico; quiz sobre reconhecer/prevenir a complicação.',
    '- dia 7 conclusao: fecha o diagnóstico; quiz confirma o diagnóstico; inclua a revisão do caso.',
    'Cada quiz: enunciado claro, exatamente 5 alternativas (keys A..E), UMA correta, e uma explicação didática.',
    'DIFICULDADE (REGRA MAIS IMPORTANTE — o erro clássico é gerar questão fácil): nível de prova de residência',
    '(ENARE/ENAMED). Cada quiz EXIGE raciocínio sobre ESTE caso — integrar os dados da vinheta para decidir — nunca',
    'cultura geral, definição isolada ou reconhecimento imediato. PROIBIDO: pergunta cuja resposta é óbvia pelo enunciado,',
    'alternativa absurda/de preenchimento, ou acerto por eliminação trivial.',
    'DISTRATORES (CRÍTICO): das 5 alternativas, pelo menos 3 devem ser ERRADAS MAS MUITO PLAUSÍVEIS — opções que um',
    'bom residente consideraria seriamente: o diferencial clássico mais provável, a armadilha/erro frequente de prova,',
    'a conduta "quase certa" que falha num detalhe. A correta NÃO pode ser a única séria/completa, nem a mais longa; a',
    'diferença entre a correta e os melhores distratores está num DETALHE FINO do caso (um achado discriminante, um valor, uma contraindicação).',
    'AUTO-CHECAGEM obrigatória por quiz: se um bom aluno acerta SEM ler a vinheta (por cultura geral) ou por eliminação',
    'óbvia, a questão está FÁCIL DEMAIS — reescreva deixando os distratores mais fortes e a decisão dependente de um dado do caso.',
    'EXEMPLO do nível: em vez de "Qual o provável diagnóstico?" com uma doença evidente, pergunte "qual achado DESCARTA o',
    'principal diferencial?" ou "qual o próximo passo que muda a conduta?", com 3 alternativas defensáveis à primeira vista.',
    'Na EXPLICAÇÃO, diga por que a correta é certa E por que os 2 principais distratores enganam (e o que os descarta).',
    'A narrativa de cada dia revela só o que é apropriado àquele ponto (sem entregar o diagnóstico antes do dia 5).',
    'Responda SOMENTE um JSON válido com as chaves: title, true_diagnosis, overview, review,',
    'days[] (day_index 1..7, stage em [anamnese,exame,complementares,sintese,conduta,complicacoes,conclusao], narrative,',
    'quiz{prompt, options[{key,text}], correct_key, explanation}).',
  ].join('\n')
}

export function parseWeeklyCase(raw: string): GeneratedWeek | null {
  try {
    const o = JSON.parse(raw) as GeneratedWeek
    if (!o?.title || !o.true_diagnosis || !o.overview || !o.review || !Array.isArray(o.days) || o.days.length !== 7) return null
    for (const d of o.days) {
      if (!STAGES.includes(d.stage as (typeof STAGES)[number])) return null
      const q = d.quiz
      if (!q?.prompt || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 5) return null
      if (!q.options.some(op => op.key === q.correct_key)) return null
    }
    return o
  } catch { return null }
}

/** PASSE DE EDIÇÃO: reescreve o caso para remover VAZAMENTO (resposta no enunciado ou em dias
 *  anteriores) e aumentar a dificuldade. Recebe o caso gerado; devolve o MESMO schema corrigido. */
export function buildHardenPrompt(week: GeneratedWeek): string {
  const caseJson = JSON.stringify({ title: week.title, true_diagnosis: week.true_diagnosis, overview: week.overview, review: week.review, days: week.days })
  return [
    'Você é um editor RIGOROSO de provas de residência. Recebe um "caso da semana" de 7 dias (um quiz por dia) e o REESCREVE para eliminar facilidade e VAZAMENTO de resposta.',
    'Corrija EM CADA quiz:',
    '1) VAZAMENTO NO ENUNCIADO: a resposta NÃO pode estar dita nem obviamente implícita no enunciado/narrativa daquele mesmo dia.',
    '2) VAZAMENTO ENTRE DIAS: a resposta de um dia NÃO pode ser deduzível das narrativas/quizzes/explicações dos dias ANTERIORES. As narrativas dos dias 1 a 4 NÃO podem nomear nem entregar o diagnóstico verdadeiro (ele só se fecha a partir do dia 5).',
    '3) FACILIDADE: cada quiz EXIGE raciocínio integrando os dados do caso — proibido acerto por cultura geral, eliminação óbvia ou reconhecimento imediato. Pelo menos 3 das 5 alternativas devem ser MUITO plausíveis; a correta não pode ser a única completa/mais longa; a diferença está num detalhe fino (um achado, um valor, uma contraindicação).',
    'Dica de reescrita: prefira perguntas de 2ª ordem ("qual achado DESCARTA o principal diferencial?", "qual próximo passo MUDA a conduta?", "qual o erro mais provável aqui?") em vez de "qual o diagnóstico?".',
    'REGRAS: mantenha o MESMO true_diagnosis, o arco do caso, os 7 estágios e EXATAMENTE 5 alternativas por quiz. A explicação deve justificar a correta E por que os 2 melhores distratores enganam.',
    'Caso atual (JSON):',
    caseJson,
    '',
    'Responda SOMENTE o JSON corrigido, MESMO schema: {title, true_diagnosis, overview, review, days[{day_index, stage, narrative, quiz{prompt, options[{key,text}], correct_key, explanation}}]}.',
  ].join('\n')
}

export type ChallengeVerdict = { i: number; leaked_stem: boolean; leaked_prior: boolean; facil: boolean; resposta?: string; ambigua?: boolean }

/** JUIZ: audita cada dia SEM ver o gabarito — vazamento, facilidade, ambiguidade e qual a
 *  resposta correta na opinião dele (para conferir contra o gabarito marcado). */
export function buildChallengeJudgePrompt(week: GeneratedWeek): string {
  const list = week.days.map((d) =>
    `DIA ${d.day_index} (${d.stage})\nNARRATIVA: ${d.narrative}\nPERGUNTA: ${d.quiz.prompt}\nALTERNATIVAS:\n${d.quiz.options.map((o) => `${o.key}) ${o.text}`).join('\n')}`,
  ).join('\n\n')
  return [
    'Você audita a QUALIDADE de um "caso da semana" de residência (7 dias). Para CADA dia, considerando as narrativas dos dias anteriores como já conhecidas pelo aluno, avalie:',
    '- resposta: a ÚNICA melhor alternativa segundo as diretrizes atuais (a letra).',
    '- ambigua: true se mais de uma alternativa é defensável OU se o enunciado não traz um dado que DISCRIMINE a resposta.',
    '- leaked_stem: true se a resposta está dita ou óbvia no próprio enunciado+narrativa daquele dia.',
    '- leaked_prior: true se a resposta é deduzível das narrativas dos dias ANTERIORES (inclui o diagnóstico já nomeado/entregue antes do dia 5).',
    '- facil: true se um bom aluno acerta SEM raciocinar sobre o caso (cultura geral/eliminação óbvia) OU se menos de 3 alternativas são realmente plausíveis.',
    'Seja SEVERO — na dúvida, marque true.',
    '',
    list,
    '',
    'Responda SOMENTE JSON: {"d":[{"i":1,"resposta":"A","ambigua":false,"leaked_stem":false,"leaked_prior":false,"facil":false}]} — uma entrada por dia (i=day_index).',
  ].join('\n')
}

export function parseChallengeJudge(raw: string): ChallengeVerdict[] | null {
  try {
    const o = JSON.parse(raw) as { d?: ChallengeVerdict[] }
    return Array.isArray(o.d) ? o.d.filter((v) => typeof v?.i === 'number') : null
  } catch { return null }
}
