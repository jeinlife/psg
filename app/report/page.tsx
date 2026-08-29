"use client";

import { useEffect, useState } from "react";

type Monthly = { month: string; income: number; expense: number; profit: number };
type Vat = {
  periodLabel: string;
  salesGross: number;
  salesVat: number;
  purchaseVat: number;
  deemedInputCredit: number;
  cardCredit: number;
  estimated: number;
};
type IncomeTax = {
  totalIncome: number;
  totalExpense: number;
  netIncome: number;
  basicDeduction: number;
  taxBase: number;
  rate: number;
  calculatedTax: number;
  localTax: number;
  total: number;
};
type Report = {
  year: number;
  taxpayerType: string;
  monthly: Monthly[];
  vat: Vat[];
  incomeTax: IncomeTax;
};

const fmt = (n: number) => n.toLocaleString("ko-KR");

export default function ReportPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [data, setData] = useState<Report | null>(null);

  useEffect(() => {
    fetch(`/api/report?year=${year}`).then((r) => r.json()).then(setData);
  }, [year]);

  const years = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i);

  return (
    <div>
      <div className="mb-5 flex items-center gap-3">
        <h1 className="text-xl font-bold">리포트</h1>
        <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y} value={y}>{y}년</option>
          ))}
        </select>
      </div>

      {!data ? (
        <p className="text-mut">불러오는 중…</p>
      ) : (
        <>
          <h2 className="mb-2 text-sm font-bold text-ink-soft">부가가치세 예상 세액</h2>
          <div className="mb-6 grid gap-4 md:grid-cols-2">
            {data.vat.map((v) => (
              <div key={v.periodLabel} className="rounded-xl border border-line bg-surface p-5">
                <div className="text-xs font-medium text-mut">{v.periodLabel}</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">
                  {v.estimated >= 0 ? `${fmt(v.estimated)}원` : `환급 예상 ${fmt(-v.estimated)}원`}
                </div>
                <dl className="mt-3 grid gap-1 text-xs text-ink-soft">
                  <Row k="매출 총액" v={`${fmt(v.salesGross)}원`} />
                  {data.taxpayerType === "general" && (
                    <>
                      <Row k="매출세액" v={`${fmt(v.salesVat)}원`} />
                      <Row k="매입세액 (−)" v={`${fmt(v.purchaseVat)}원`} />
                    </>
                  )}
                  <Row k="의제매입세액공제 (−)" v={`${fmt(v.deemedInputCredit)}원`} />
                  <Row k="카드 등 발행세액공제 (−)" v={`${fmt(v.cardCredit)}원`} />
                </dl>
              </div>
            ))}
          </div>
          <p className="mb-8 text-xs text-mut">
            참고용 개략치입니다. 의제매입·발행세액공제는 한도와 요건이 있으며, 실제 세액은 신고
            시점의 세법과 홈택스 자료 기준으로 확정됩니다.
          </p>

          <h2 className="mb-2 text-sm font-bold text-ink-soft">
            종합소득세 개략 추정 ({data.year + 1}년 5월 신고분)
          </h2>
          <div className="mb-2 rounded-xl border border-line bg-surface p-5">
            <div className="text-xs font-medium text-mut">예상 세액 (지방소득세 포함)</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{fmt(data.incomeTax.total)}원</div>
            <dl className="mt-3 grid gap-1 text-xs text-ink-soft md:grid-cols-2 md:gap-x-10">
              <Row k="총수입금액 (부가세 제외)" v={`${fmt(data.incomeTax.totalIncome)}원`} />
              <Row k="필요경비 (−)" v={`${fmt(data.incomeTax.totalExpense)}원`} />
              <Row k="소득금액" v={`${fmt(data.incomeTax.netIncome)}원`} />
              <Row k="기본공제 (−)" v={`${fmt(data.incomeTax.basicDeduction)}원`} />
              <Row k="과세표준 (개략)" v={`${fmt(data.incomeTax.taxBase)}원`} />
              <Row k="적용세율" v={`${Math.round(data.incomeTax.rate * 100)}%`} />
              <Row k="산출세액" v={`${fmt(data.incomeTax.calculatedTax)}원`} />
              <Row k="지방소득세 (10%)" v={`${fmt(data.incomeTax.localTax)}원`} />
            </dl>
          </div>
          <p className="mb-8 text-xs text-mut">
            기본공제(본인 150만 원)만 반영한 참고치입니다. 부양가족 인적공제, 국민연금·노란우산
            소득공제, 세액공제·감면은 반영되지 않아 실제 세액은 이보다 낮을 수 있습니다.
          </p>

          <h2 className="mb-2 text-sm font-bold text-ink-soft">월별 손익 (부가세 포함)</h2>
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-mut">
                  <th className="px-3 py-2.5">월</th>
                  <th className="px-3 py-2.5 text-right">수입</th>
                  <th className="px-3 py-2.5 text-right">비용</th>
                  <th className="px-3 py-2.5 text-right">차액</th>
                </tr>
              </thead>
              <tbody>
                {data.monthly.map((m) => (
                  <tr key={m.month} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 tabular-nums">{m.month}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(m.income)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(m.expense)}</td>
                    <td className={`px-3 py-2 text-right font-medium tabular-nums ${m.profit < 0 ? "text-bad" : "text-good"}`}>
                      {fmt(m.profit)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-accent-soft/40 font-bold">
                  <td className="px-3 py-2">합계</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmt(data.monthly.reduce((s, m) => s + m.income, 0))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmt(data.monthly.reduce((s, m) => s + m.expense, 0))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmt(data.monthly.reduce((s, m) => s + m.profit, 0))}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between">
      <dt>{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
