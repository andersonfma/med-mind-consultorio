import { USAGE_FEATURES, type UsageSeries } from '@/lib/analytics/usage'

// Heatmap: recursos (linhas) × semanas (colunas). Cada célula mostra alunos DISTINTOS
// (número em destaque) e total de usos (abaixo, discreto). Intensidade do fundo =
// alunos distintos relativo ao pico da janela.
export function UsageFrequencyPanel({ series, title = 'Frequência de uso por recurso' }: { series: UsageSeries; title?: string }) {
  const { weeks, totals, maxStudents } = series
  const bg = (students: number) => {
    if (students <= 0 || maxStudents <= 0) return undefined
    const a = 0.12 + 0.6 * (students / maxStudents) // 0.12–0.72
    return { backgroundColor: `color-mix(in srgb, var(--color-primary) ${Math.round(a * 100)}%, transparent)` }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <span className="text-[11px] text-muted">últimas {weeks.length} semanas</span>
      </div>
      <p className="mb-3 text-[11px] text-muted">Em cada célula: <b className="text-ink">alunos distintos</b> na semana · <span className="text-muted">total de usos</span>.</p>
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-muted">
              <th className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left text-[11px] font-medium">Recurso</th>
              {weeks.map((w) => (
                <th key={w.weekStart} className="px-1.5 py-1.5 text-center text-[11px] font-medium tabular-nums">{w.label}</th>
              ))}
              <th className="px-2 py-1.5 text-center text-[11px] font-semibold text-ink">Janela</th>
            </tr>
          </thead>
          <tbody>
            {USAGE_FEATURES.map((f) => (
              <tr key={f.key}>
                <td className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left font-medium text-ink">{f.label}</td>
                {weeks.map((w) => {
                  const c = w.byFeature[f.key]
                  return (
                    <td key={w.weekStart} className="border border-border/40 px-1.5 py-1.5 text-center align-middle" style={bg(c.students)}>
                      {c.uses === 0 ? (
                        <span className="text-muted/40">·</span>
                      ) : (
                        <div className="leading-tight">
                          <span className="font-display text-sm font-bold tabular-nums text-ink">{c.students}</span>
                          <span className="block text-[10px] tabular-nums text-muted">{c.uses} {c.uses === 1 ? 'uso' : 'usos'}</span>
                        </div>
                      )}
                    </td>
                  )
                })}
                <td className="border border-border/40 bg-surface-2/30 px-2 py-1.5 text-center align-middle">
                  <div className="leading-tight">
                    <span className="font-display text-sm font-bold tabular-nums text-primary">{totals[f.key].students}</span>
                    <span className="block text-[10px] tabular-nums text-muted">{totals[f.key].uses} {totals[f.key].uses === 1 ? 'uso' : 'usos'}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted">A coluna <b className="text-primary">Janela</b> conta alunos distintos no período inteiro (não é a soma das semanas — um aluno que usou em 3 semanas conta 1).</p>
    </section>
  )
}
