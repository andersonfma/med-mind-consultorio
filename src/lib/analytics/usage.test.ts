import { describe, it, expect } from 'vitest'
import { usageFrequency, type UsageEvent } from './usage'

// Semana de referência: segunda 30/11/2026 (BRT). 09h BRT = 12h UTC.
const brt = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m, d, h) // 12h UTC ~ 09h BRT (inequívoco)
const now = brt(2026, 11, 2, 12) // qua 02/12/2026

describe('usageFrequency', () => {
  it('conta alunos distintos e usos por recurso na semana', () => {
    const ev: UsageEvent[] = [
      { userId: 'a', feature: 'mapas', ts: brt(2026, 11, 1) }, // seg 01/12
      { userId: 'a', feature: 'mapas', ts: brt(2026, 11, 1) }, // mesmo aluno, 2º uso
      { userId: 'b', feature: 'mapas', ts: brt(2026, 11, 2) }, // outro aluno
      { userId: 'a', feature: 'desafio', ts: brt(2026, 11, 2) },
    ]
    const s = usageFrequency(ev, now, 4)
    const cur = s.weeks[s.weeks.length - 1] // semana corrente (30/11)
    expect(cur.byFeature.mapas).toEqual({ students: 2, uses: 3 })
    expect(cur.byFeature.desafio).toEqual({ students: 1, uses: 1 })
    expect(cur.byFeature.simulador).toEqual({ students: 0, uses: 0 })
  })

  it('separa semanas diferentes e totaliza alunos distintos na janela', () => {
    const ev: UsageEvent[] = [
      { userId: 'a', feature: 'mapas', ts: brt(2026, 10, 25) }, // semana anterior
      { userId: 'a', feature: 'mapas', ts: brt(2026, 11, 1) },  // semana corrente (mesmo aluno)
      { userId: 'b', feature: 'mapas', ts: brt(2026, 11, 1) },
    ]
    const s = usageFrequency(ev, now, 4)
    // total de usos = 3, mas alunos distintos na janela = 2 (a, b)
    expect(s.totals.mapas).toEqual({ students: 2, uses: 3 })
    expect(s.weeks).toHaveLength(4)
  })

  it('ignora eventos fora da janela', () => {
    const ev: UsageEvent[] = [{ userId: 'a', feature: 'mapas', ts: brt(2026, 9, 1) }] // out, fora de 4 semanas
    const s = usageFrequency(ev, now, 4)
    expect(s.totals.mapas).toEqual({ students: 0, uses: 0 })
  })

  it('usa a fronteira de semana em BRT (domingo 23h BRT ainda é a semana que começou na segunda)', () => {
    // 03/12 (qui) 01h UTC = 02/12 (qua) 22h BRT → semana da segunda 30/11
    const ev: UsageEvent[] = [{ userId: 'a', feature: 'desafio', ts: Date.UTC(2026, 11, 3, 1) }]
    const s = usageFrequency(ev, Date.UTC(2026, 11, 3, 1), 2)
    const cur = s.weeks[s.weeks.length - 1]
    expect(cur.weekStart).toBe('2026-11-30')
    expect(cur.byFeature.desafio.uses).toBe(1)
  })
})
