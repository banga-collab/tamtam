"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface FinancePoint {
  day: string;
  sales: number;
  material: number;
  waste: number;
  charges: number;
  salaries: number;
  result: number;
}

const SALES = "#0f7b5f";
const COSTS = "#c3c8d0";
const fmt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const tick = { fontSize: 13, fill: "#6b717d", fontFamily: "var(--font-display)" };

/** Two bars per day: what came in, what went out. Details on hover. */
export function FinanceChart({ data }: { data: FinancePoint[] }) {
  const rows = data.map((d) => ({
    ...d,
    costs: d.material + d.waste + d.charges + d.salaries,
    label: new Date(`${d.day}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }),
  }));
  return (
    <div>
      <div className="mb-4 flex gap-5 text-[14px] text-ink-2">
        <span className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: SALES }} />Ventes</span>
        <span className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: COSTS }} />Dépenses</span>
      </div>
      <div className="h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="#eef0f3" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} interval="preserveStartEnd" minTickGap={24} />
            <YAxis tickLine={false} axisLine={false} width={44} tick={tick} tickFormatter={(v) => (v >= 1000 ? `${fmt.format(v / 1000)}k` : fmt.format(v))} />
            <Tooltip
              cursor={{ fill: "rgba(20,20,19,0.04)" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof rows)[number];
                const line = (label: string, v: number, strong = false) => (
                  <div className={`flex justify-between gap-8 ${strong ? "font-semibold" : ""}`}>
                    <span className={strong ? "" : "text-muted"}>{label}</span>
                    <span className="num">{fmt.format(v)} MAD</span>
                  </div>
                );
                return (
                  <div className="min-w-[230px] rounded-xl border border-line bg-surface px-4 py-3 text-[14px] shadow-pop">
                    <div className="mb-2 font-medium first-letter:uppercase">
                      {new Date(`${p.day}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
                    </div>
                    <div className="space-y-1">
                      {line("Ventes", p.sales)}
                      {line("Marchandise", p.material + p.waste)}
                      {line("Charges", p.charges)}
                      {line("Salaires", p.salaries)}
                      <div className="mt-1 border-t border-line pt-1.5">{line(p.result >= 0 ? "Gain" : "Perte", Math.abs(p.result), true)}</div>
                    </div>
                  </div>
                );
              }}
            />
            <Bar dataKey="sales" fill={SALES} radius={[4, 4, 0, 0]} maxBarSize={18} />
            <Bar dataKey="costs" fill={COSTS} radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
