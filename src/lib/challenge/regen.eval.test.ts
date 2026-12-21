// @vitest-environment node
//
// Regenera o CASO DA SEMANA vigente com o pipeline de qualidade (gerar → endurecer →
// julgar → regenerar), usando os PROMPTS REAIS deste módulo. Substitui o caso atual via
// REST (service role). NÃO roda na suíte normal.
//   RUN_LIVE_EVAL=1 npx vitest run src/lib/challenge/regen.eval.test.ts
import { describe, it } from 'vitest'
import { readFileSync } from 'node:fs'
import OpenAI from 'openai'
import {
  buildWeeklyCasePrompt, buildHardenPrompt, buildChallengeJudgePrompt,
  parseWeeklyCase, parseChallengeJudge, shuffleWeekAnswers, type GeneratedWeek,
} from './prompts'

const LIVE = process.env.RUN_LIVE_EVAL === '1'
const env = (k: string) => {
  const s = readFileSync(new URL('../../../.env.local', import.meta.url), 'utf8')
  const l = s.split(/\r?\n/).find((x) => x.startsWith(k + '='))
  return l ? l.slice(k.length + 1).trim().replace(/^["']|["']$/g, '') : ''
}
const addDays = (ymd: string, n: number) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

describe.skipIf(!LIVE)('regenera caso da semana (pipeline de qualidade)', () => {
  it('gera → endurece → julga e substitui o caso vigente', async () => {
    const OAI = env('OPENAI_API_KEY'), URL = env('NEXT_PUBLIC_SUPABASE_URL'), KEY = env('SUPABASE_SERVICE_ROLE_KEY')
    const client = new OpenAI({ apiKey: OAI })
    const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }
    const rest = (p: string, o: RequestInit = {}) => fetch(`${URL}/rest/v1/${p}`, { ...o, headers: { ...H, ...(o.headers as object) } })
    const ask = async (content: string) => {
      const c = await client.chat.completions.create({ model: 'gpt-4.1', response_format: { type: 'json_object' }, messages: [{ role: 'user', content }] }, { timeout: 90_000 })
      return c.choices[0]?.message?.content ?? ''
    }
    const harden = async (w: GeneratedWeek) => parseWeeklyCase(await ask(buildHardenPrompt(w)))
    const judgeClean = async (w: GeneratedWeek) => {
      const v = parseChallengeJudge(await ask(buildChallengeJudgePrompt(w)))
      if (!v) return true
      const correct = new Map(w.days.map((d) => [d.day_index, d.quiz.correct_key]))
      const bad = v.filter((x) => x.leaked_stem || x.leaked_prior || x.facil || x.ambigua || (x.resposta != null && correct.get(x.i) != null && x.resposta !== correct.get(x.i)))
      if (bad.length) console.log('[juiz] dias com problema:', bad.map((b) => `${b.i}${b.leaked_stem ? ' enun' : ''}${b.leaked_prior ? ' prévio' : ''}${b.facil ? ' fácil' : ''}${b.ambigua ? ' ambígua' : ''}${b.resposta && correct.get(b.i) !== b.resposta ? ' gabarito' : ''}`).join(', '))
      return bad.length === 0
    }

    // pipeline de qualidade (igual ao generateQualityWeeklyCase)
    let week: GeneratedWeek | null = null
    for (let a = 0; a < 3 && !week; a++) {
      const raw = parseWeeklyCase(await ask(buildWeeklyCasePrompt())); if (!raw) continue
      let w = (await harden(raw)) ?? raw
      if (await judgeClean(w)) { week = w; break }
      w = (await harden(w)) ?? w
      if (await judgeClean(w)) { week = w; break }
      if (a === 2) week = w
      console.log(`[attempt ${a}] ainda com ressalvas, ${a < 2 ? 'regenerando' : 'usando melhor esforço'}`)
    }
    if (!week) { console.log('FALHA: sem caso'); return }
    week = shuffleWeekAnswers(week) // distribui o gabarito (senão fica tudo A)
    console.log('novo diagnóstico:', week.true_diagnosis)

    // week_start = segunda-feira da semana CORRENTE em Brasília (UTC-3)
    const br = new Date(Date.now() - 3 * 3_600_000)
    const dow = br.getUTCDay(); const back = dow === 0 ? 6 : dow - 1
    const mon = new Date(Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), br.getUTCDate() - back))
    const week_start = mon.toISOString().slice(0, 10)
    const exists = await rest(`weekly_cases?select=id&week_start=eq.${week_start}`).then((r) => r.json())
    if (exists.length) { await rest(`weekly_cases?id=eq.${exists[0].id}`, { method: 'DELETE' }) } // substitui se já houver
    const wc = await rest('weekly_cases', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ week_start, specialty: 'Clínica Médica', title: week.title, true_diagnosis: week.true_diagnosis, overview: week.overview, review: week.review }) }).then((r) => r.json())
    const caseId = wc[0].id
    for (const d of week.days) {
      const q = await rest('quizzes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ author_id: null, prompt: d.quiz.prompt, options: d.quiz.options, correct_key: d.quiz.correct_key, explanation: d.quiz.explanation }) }).then((r) => r.json())
      await rest('challenge_days', { method: 'POST', body: JSON.stringify({ weekly_case_id: caseId, day_index: d.day_index, reveal_date: addDays(week_start, d.day_index - 1), stage: d.stage, narrative: d.narrative, quiz_id: q[0].id }) })
    }
    console.log('OK — caso substituído para a semana', week_start)
  }, 300_000)
})
