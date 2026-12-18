import 'server-only'
import { type SupabaseClient } from '@supabase/supabase-js'
import { openai } from '@/lib/openai/client'
import { MODELS } from '@/lib/openai/models'
import { buildWeeklyCasePrompt, parseWeeklyCase, buildHardenPrompt, buildChallengeJudgePrompt, parseChallengeJudge, shuffleWeekAnswers, type GeneratedWeek } from './prompts'
import { todayBR, ymdToUTCDate } from '@/lib/datetime'

/** Gera o caso da semana + 7 quizzes coerentes (Clínica Médica). null em falha. */
export async function generateWeeklyCase(): Promise<GeneratedWeek | null> {
  const completion = await openai.chat.completions.create({
    model: MODELS.generation,
    response_format: { type: 'json_object' },
    messages: [{ role: 'user', content: buildWeeklyCasePrompt() }],
  }, { timeout: 60_000 })
  const raw = completion.choices[0]?.message?.content
  return raw ? parseWeeklyCase(raw) : null
}

/** Passe de EDIÇÃO: reescreve o caso para remover vazamento e endurecer. null se falhar. */
async function hardenWeeklyCase(week: GeneratedWeek): Promise<GeneratedWeek | null> {
  try {
    const completion = await openai.chat.completions.create({
      model: MODELS.generation,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: buildHardenPrompt(week) }],
    }, { timeout: 90_000 })
    const raw = completion.choices[0]?.message?.content
    return raw ? parseWeeklyCase(raw) : null
  } catch { return null }
}

/** JUIZ: audita vazamento/facilidade. Em falha, degrada p/ "limpo" (não bloqueia). */
async function judgeWeeklyCase(week: GeneratedWeek): Promise<boolean> {
  try {
    const completion = await openai.chat.completions.create({
      model: MODELS.generation,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: buildChallengeJudgePrompt(week) }],
    }, { timeout: 90_000 })
    const v = parseChallengeJudge(completion.choices[0]?.message?.content ?? '{}')
    if (!v) return true
    const correctByDay = new Map(week.days.map((d) => [d.day_index, d.quiz.correct_key]))
    return !v.some((x) => {
      const wrongGabarito = x.resposta != null && correctByDay.get(x.i) != null && x.resposta !== correctByDay.get(x.i)
      return x.leaked_stem || x.leaked_prior || x.facil || x.ambigua || wrongGabarito
    })
  } catch { return true }
}

/** Pipeline de QUALIDADE do caso da semana: gerar → endurecer → julgar → regenerar.
 *  Como o caso é semanal (1 geração), vale o esforço extra de calls. */
export async function generateQualityWeeklyCase(): Promise<GeneratedWeek | null> {
  let best: GeneratedWeek | null = null
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await generateWeeklyCase()
    if (!raw) continue
    let week = (await hardenWeeklyCase(raw)) ?? raw
    best = week
    if (await judgeWeeklyCase(week)) return week
    // 2ª passada de edição sobre o mesmo caso antes de desistir desta geração
    week = (await hardenWeeklyCase(week)) ?? week
    best = week
    if (await judgeWeeklyCase(week)) return week
    // ainda ruim → nova geração no próximo attempt
  }
  return best // melhor esforço mesmo que o juiz ainda aponte algo
}

/** Segunda-feira da PRÓXIMA semana (calendário de Brasília), YYYY-MM-DD. */
export function nextMonday(now: Date): string {
  const d = ymdToUTCDate(todayBR(now)) // calendário de Brasília tratado como UTC-midnight
  const dow = d.getUTCDay()
  const add = ((8 - dow) % 7) || 7
  d.setUTCDate(d.getUTCDate() + add)
  return d.toISOString().slice(0, 10)
}

/** Segunda-feira da semana CORRENTE (calendário de Brasília), YYYY-MM-DD. */
export function thisMonday(now: Date): string {
  const d = ymdToUTCDate(todayBR(now))
  const dow = d.getUTCDay() // 0=dom..6=sáb
  d.setUTCDate(d.getUTCDate() - (dow === 0 ? 6 : dow - 1))
  return d.toISOString().slice(0, 10)
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export type GenerateResult =
  | { status: 'skipped'; weekStart: string }
  | { status: 'created'; weekStart: string }
  | { status: 'genfail' }
  | { status: 'persistfail' }

/** Idempotente: gera e persiste o caso da PRÓXIMA semana se ainda não existir. */
export async function generateAndPersistNextWeek(admin: SupabaseClient, now: Date): Promise<GenerateResult> {
  return generateAndPersistForWeek(admin, nextMonday(now))
}

/** Idempotente: gera e persiste o caso para a semana `weekStart` (segunda, YYYY-MM-DD). */
export async function generateAndPersistForWeek(admin: SupabaseClient, weekStart: string): Promise<GenerateResult> {
  const { data: existing } = await admin.from('weekly_cases').select('id').eq('week_start', weekStart).maybeSingle()
  if (existing) return { status: 'skipped', weekStart }

  const base = await generateQualityWeeklyCase()
  if (!base) return { status: 'genfail' }
  const week = shuffleWeekAnswers(base) // distribui o gabarito (senão fica tudo A)

  const { data: wc, error: wcErr } = await admin.from('weekly_cases')
    .insert({ week_start: weekStart, specialty: 'Clínica Médica', title: week.title, true_diagnosis: week.true_diagnosis, overview: week.overview, review: week.review })
    .select('id').single()
  if (wcErr || !wc) return { status: 'persistfail' }
  const caseId = (wc as { id: string }).id

  try {
    for (const d of week.days) {
      const { data: q, error: qErr } = await admin.from('quizzes')
        .insert({ author_id: null, prompt: d.quiz.prompt, options: d.quiz.options, correct_key: d.quiz.correct_key, explanation: d.quiz.explanation })
        .select('id').single()
      if (qErr || !q) throw new Error('quiz insert')
      const { error: dErr } = await admin.from('challenge_days').insert({
        weekly_case_id: caseId, day_index: d.day_index, reveal_date: addDays(weekStart, d.day_index - 1),
        stage: d.stage, narrative: d.narrative, quiz_id: (q as { id: string }).id,
      })
      if (dErr) throw new Error('day insert')
    }
  } catch {
    await admin.from('weekly_cases').delete().eq('id', caseId)
    return { status: 'persistfail' }
  }

  return { status: 'created', weekStart }
}
