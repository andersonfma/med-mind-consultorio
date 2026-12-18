import { describe, it, expect } from 'vitest'
import { buildWeeklyCasePrompt, parseWeeklyCase, parseChallengeJudge, shuffleWeekAnswers } from './prompts'

describe('shuffleWeekAnswers', () => {
  const mkDay = (correct: string) => ({
    day_index: 1, stage: 'anamnese',
    narrative: 'n',
    quiz: { prompt: 'p', options: [{ key: 'A', text: 'certa' }, { key: 'B', text: 'x' }, { key: 'C', text: 'y' }, { key: 'D', text: 'z' }, { key: 'E', text: 'w' }], correct_key: correct, explanation: 'e' },
  })
  it('reatribui letras preservando a alternativa correta pelo TEXTO', () => {
    const week = { title: 't', true_diagnosis: 'd', overview: 'o', review: 'r', days: [mkDay('A')] }
    // rng fixo que embaralha de forma previsível (sempre troca com o início)
    const out = shuffleWeekAnswers(week as never, () => 0)
    const q = out.days[0].quiz
    const correctOpt = q.options.find((o) => o.key === q.correct_key)!
    expect(correctOpt.text).toBe('certa') // a correta continua sendo o mesmo TEXTO
    expect(q.options.map((o) => o.key)).toEqual(['A', 'B', 'C', 'D', 'E']) // letras sequenciais
  })
})

describe('parseChallengeJudge', () => {
  it('lê os veredictos por dia', () => {
    const v = parseChallengeJudge('{"d":[{"i":1,"leaked_stem":true,"leaked_prior":false,"facil":false},{"i":2,"leaked_stem":false,"leaked_prior":false,"facil":true}]}')
    expect(v).toHaveLength(2)
    expect(v![0].leaked_stem).toBe(true)
    expect(v![1].facil).toBe(true)
  })
  it('null em JSON inválido', () => {
    expect(parseChallengeJudge('não é json')).toBeNull()
  })
})

describe('buildWeeklyCasePrompt', () => {
  it('pede Clínica Médica, 5 etapas nomeadas e JSON', () => {
    const p = buildWeeklyCasePrompt()
    expect(p).toMatch(/Clínica Médica/)
    for (const s of ['anamnese', 'exame', 'complementares', 'conduta', 'conclusao']) expect(p).toContain(s)
    expect(p).toMatch(/JSON/i)
  })
})

describe('parseWeeklyCase', () => {
  it('valida 7 dias, options 2-5 e correct_key presente', () => {
    const good = JSON.stringify({
      title: 'x', true_diagnosis: 'y', overview: 'o', review: 'r',
      days: ['anamnese', 'exame', 'complementares', 'sintese', 'conduta', 'complicacoes', 'conclusao'].map((stage, i) => ({
        day_index: i + 1, stage, narrative: 'n',
        quiz: { prompt: 'p', options: [{ key: 'A', text: 'a' }, { key: 'B', text: 'b' }], correct_key: 'A', explanation: 'e' },
      })),
    })
    expect(parseWeeklyCase(good)?.days.length).toBe(7)
  })
  it('rejeita correct_key ausente das options', () => {
    const bad = JSON.stringify({ title: 'x', true_diagnosis: 'y', overview: 'o', review: 'r', days: [{ day_index: 1, stage: 'anamnese', narrative: 'n', quiz: { prompt: 'p', options: [{ key: 'A', text: 'a' }], correct_key: 'Z' } }] })
    expect(parseWeeklyCase(bad)).toBeNull()
  })
  it('rejeita quando não há 7 dias', () => {
    const bad = JSON.stringify({ title: 'x', true_diagnosis: 'y', overview: 'o', review: 'r', days: [] })
    expect(parseWeeklyCase(bad)).toBeNull()
  })
})
