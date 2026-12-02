// Frequência de uso por funcionalidade, por alunos DISTINTOS e por total de usos,
// agregada em semanas (horário de Brasília). Pura e testável; recebe eventos já
// extraídos das tabelas. Reutilizada no painel admin (base toda) e no da faculdade (turma).

export type FeatureKey = 'simulador' | 'desafio' | 'simulados' | 'mapas' | 'social'
export const USAGE_FEATURES: { key: FeatureKey; label: string }[] = [
  { key: 'simulador', label: 'Simulador' },
  { key: 'desafio', label: 'Desafio' },
  { key: 'simulados', label: 'Simulados' },
  { key: 'mapas', label: 'Mapas' },
  { key: 'social', label: 'Spaces' },
]

export type UsageEvent = { userId: string; feature: FeatureKey; ts: number }
export type Cell = { students: number; uses: number }
export type UsageWeek = { weekStart: string; label: string; byFeature: Record<FeatureKey, Cell> }
export type UsageSeries = {
  weeks: UsageWeek[]
  totals: Record<FeatureKey, Cell> // na janela inteira: alunos distintos + usos
  maxStudents: number // p/ normalizar o heatmap
}

const DAY = 86_400_000
const BR_OFFSET = 3 * 3_600_000 // Brasília = UTC-3 (fixo desde 2019)

/** Segunda-feira (00:00 BRT) da semana que contém `ms`, como YYYY-MM-DD (data BRT). */
function brMondayYmd(ms: number): string {
  const d = new Date(ms - BR_OFFSET)
  const dow = d.getUTCDay() // 0=dom..6=sáb
  const back = dow === 0 ? 6 : dow - 1
  const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back))
  return mon.toISOString().slice(0, 10)
}
const ymdLabel = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
const emptyCell = (): Record<FeatureKey, Cell> =>
  Object.fromEntries(USAGE_FEATURES.map((f) => [f.key, { students: 0, uses: 0 }])) as Record<FeatureKey, Cell>

/** Série semanal das últimas `weeks` semanas (inclui a corrente), em BRT. */
export function usageFrequency(events: UsageEvent[], nowMs: number, weeks = 8): UsageSeries {
  // Semanas da janela: da segunda corrente para trás.
  const curMonday = brMondayYmd(nowMs)
  const order: string[] = []
  let cursorMs = new Date(curMonday + 'T00:00:00Z').getTime()
  for (let i = 0; i < weeks; i++) {
    order.unshift(new Date(cursorMs).toISOString().slice(0, 10))
    cursorMs -= 7 * DAY
  }
  const inWindow = new Set(order)

  // Acumuladores: Set de alunos por (semana, recurso) e por recurso (janela toda).
  const wkStudents = new Map<string, Set<string>>() // key `${week}|${feat}`
  const wkUses = new Map<string, number>()
  const totStudents: Record<FeatureKey, Set<string>> = Object.fromEntries(USAGE_FEATURES.map((f) => [f.key, new Set<string>()])) as Record<FeatureKey, Set<string>>
  const totUses: Record<FeatureKey, number> = Object.fromEntries(USAGE_FEATURES.map((f) => [f.key, 0])) as Record<FeatureKey, number>

  for (const e of events) {
    const wk = brMondayYmd(e.ts)
    if (!inWindow.has(wk)) continue
    const k = `${wk}|${e.feature}`
    if (!wkStudents.has(k)) wkStudents.set(k, new Set())
    wkStudents.get(k)!.add(e.userId)
    wkUses.set(k, (wkUses.get(k) ?? 0) + 1)
    totStudents[e.feature].add(e.userId)
    totUses[e.feature] += 1
  }

  let maxStudents = 0
  const weeksOut: UsageWeek[] = order.map((wk) => {
    const byFeature = emptyCell()
    for (const f of USAGE_FEATURES) {
      const s = wkStudents.get(`${wk}|${f.key}`)?.size ?? 0
      byFeature[f.key] = { students: s, uses: wkUses.get(`${wk}|${f.key}`) ?? 0 }
      if (s > maxStudents) maxStudents = s
    }
    return { weekStart: wk, label: ymdLabel(wk), byFeature }
  })

  const totals = emptyCell()
  for (const f of USAGE_FEATURES) totals[f.key] = { students: totStudents[f.key].size, uses: totUses[f.key] }

  return { weeks: weeksOut, totals, maxStudents }
}
