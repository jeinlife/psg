"use client";

import { useCallback, useEffect, useState } from "react";
import { CHANNEL_LABELS, EVIDENCE_LABELS } from "@/lib/accounts";

type Tx = {
  id: number;
  date: string;
  account_name: string;
  account_kind: string;
  description: string;
  counterparty: string;
  amount: number;
  vat_amount: number;
  channel: string | null;
  evidence: string | null;
};

const fmt = (n: number) => n.toLocaleString("ko-KR");

export default function LedgerPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<Tx[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/transactions?month=${month}`);
    setRows(await res.json());
    setLoading(false);
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (id: number) => {
    if (!confirm("이 거래를 삭제할까요? (장부에서 숨겨지며 데이터는 보존됩니다)")) return;
    await fetch(`/api/transactions/${id}`, { method: "DELETE" });
    load();
  };

  const income = rows
    .filter((r) => r.account_kind === "income")
    .reduce((s, r) => s + r.amount + r.vat_amount, 0);
  const expense = rows
    .filter((r) => r.account_kind === "expense")
    .reduce((s, r) => s + r.amount + r.vat_amount, 0);

  const year = month.slice(0, 4);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold">장부</h1>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
        <a
          href={`/api/export?year=${year}`}
          className="rounded-md border border-accent px-4 py-2 text-sm font-semibold text-accent hover:bg-accent-soft"
        >
          {year}년 간편장부 엑셀 다운로드
        </a>
      </div>

      <div className="mb-5 grid grid-cols-3 gap-3 text-sm">
        <Stat label="수입 (부가세 포함)" value={`${fmt(income)}원`} tone="good" />
        <Stat label="비용 (부가세 포함)" value={`${fmt(expense)}원`} tone="bad" />
        <Stat label="차액" value={`${fmt(income - expense)}원`} tone="ink" />
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-mut">
              <th className="px-3 py-2.5">일자</th>
              <th className="px-3 py-2.5">계정과목</th>
              <th className="px-3 py-2.5">거래내용</th>
              <th className="px-3 py-2.5">거래처</th>
              <th className="px-3 py-2.5 text-right">공급가액</th>
              <th className="px-3 py-2.5 text-right">부가세</th>
              <th className="px-3 py-2.5">채널/증빙</th>
              <th className="px-3 py-2.5"></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-mut">불러오는 중…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-mut">이 달의 거래가 없습니다.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{r.date}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={
                        r.account_kind === "income"
                          ? "rounded bg-good-soft px-1.5 py-0.5 text-xs text-good"
                          : "rounded bg-accent-soft px-1.5 py-0.5 text-xs text-accent"
                      }
                    >
                      {r.account_name}
                    </span>
                  </td>
                  <td className="px-3 py-2">{r.description}</td>
                  <td className="px-3 py-2">{r.counterparty}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(r.amount)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(r.vat_amount)}</td>
                  <td className="px-3 py-2 text-xs text-mut whitespace-nowrap">
                    {[
                      r.channel ? CHANNEL_LABELS[r.channel] : null,
                      r.evidence ? EVIDENCE_LABELS[r.evidence] : null,
                    ].filter(Boolean).join(" · ")}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button onClick={() => remove(r.id)} className="text-xs text-mut hover:text-bad">
                      삭제
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  const color = tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className="text-xs text-mut">{label}</div>
      <div className={`mt-1 text-base font-bold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}
