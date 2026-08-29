"use client";

import { useEffect, useState } from "react";
import { EVIDENCE_LABELS } from "@/lib/accounts";

type Account = { id: number; code: string; name: string; kind: string };

const today = () => new Date().toISOString().slice(0, 10);

export default function HomePage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [toast, setToast] = useState("");

  useEffect(() => {
    fetch("/api/accounts").then((r) => r.json()).then(setAccounts);
  }, []);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <SalesCloseForm onDone={notify} />
      <ExpenseForm accounts={accounts.filter((a) => a.kind !== "income")} onDone={notify} />
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-ink px-5 py-2 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

function SalesCloseForm({ onDone }: { onDone: (msg: string) => void }) {
  const [date, setDate] = useState(today());
  const [values, setValues] = useState({ card: "", cash: "", cash_receipt: "", delivery: "" });
  const [busy, setBusy] = useState(false);

  const fields = [
    { key: "card", label: "카드 매출" },
    { key: "cash", label: "현금 매출" },
    { key: "cash_receipt", label: "현금영수증 발행 매출" },
    { key: "delivery", label: "배달앱 매출 (수수료 차감 전 총액)" },
  ] as const;

  const total = fields.reduce((s, f) => s + (Number(values[f.key]) || 0), 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/sales-close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, ...Object.fromEntries(fields.map((f) => [f.key, Number(values[f.key]) || 0])) }),
    });
    setBusy(false);
    if (res.ok) {
      setValues({ card: "", cash: "", cash_receipt: "", delivery: "" });
      onDone(`${date} 매출 마감 완료 (${total.toLocaleString("ko-KR")}원)`);
    } else {
      const { error } = await res.json();
      onDone(error ?? "저장에 실패했습니다.");
    }
  };

  return (
    <form onSubmit={submit} className="rounded-xl border border-line bg-surface p-5">
      <h2 className="mb-1 text-base font-bold">하루 매출 마감</h2>
      <p className="mb-4 text-xs text-mut">
        채널별 총액(부가세 포함)을 입력하면 매출 거래로 기록됩니다.
      </p>
      <div className="grid gap-3">
        <div className="grid gap-1">
          <label>날짜</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        {fields.map((f) => (
          <div key={f.key} className="grid gap-1">
            <label>{f.label}</label>
            <input
              type="number"
              min={0}
              step={1}
              placeholder="0"
              value={values[f.key]}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-ink-soft">
          합계 <b className="text-ink">{total.toLocaleString("ko-KR")}원</b>
        </span>
        <button
          disabled={busy || total <= 0}
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          마감 기록
        </button>
      </div>
    </form>
  );
}

function ExpenseForm({
  accounts,
  onDone,
}: {
  accounts: Account[];
  onDone: (msg: string) => void;
}) {
  const [form, setForm] = useState({
    date: today(),
    account_id: "",
    gross: "",
    description: "",
    counterparty: "",
    vat_type: "taxable",
    evidence: "card_slip",
    deemed_input: false,
  });
  const [busy, setBusy] = useState(false);

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, gross: Number(form.gross) }),
    });
    setBusy(false);
    if (res.ok) {
      setForm((f) => ({ ...f, gross: "", description: "", counterparty: "", deemed_input: false }));
      onDone("지출이 기록되었습니다.");
    } else {
      const { error } = await res.json();
      onDone(error ?? "저장에 실패했습니다.");
    }
  };

  return (
    <form onSubmit={submit} className="rounded-xl border border-line bg-surface p-5">
      <h2 className="mb-1 text-base font-bold">지출 입력</h2>
      <p className="mb-4 text-xs text-mut">금액은 부가세 포함 총액으로 입력하세요.</p>
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <label>날짜</label>
            <input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} required />
          </div>
          <div className="grid gap-1">
            <label>금액(원)</label>
            <input
              type="number" min={1} step={1} placeholder="0" required
              value={form.gross}
              onChange={(e) => set("gross", e.target.value)}
            />
          </div>
        </div>
        <div className="grid gap-1">
          <label>계정과목</label>
          <select value={form.account_id} onChange={(e) => set("account_id", e.target.value)} required>
            <option value="">선택하세요</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}{a.kind === "asset" ? " (고정자산)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <label>거래내용</label>
            <input placeholder="원두 20kg" value={form.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="grid gap-1">
            <label>거래처</label>
            <input placeholder="○○로스터리" value={form.counterparty} onChange={(e) => set("counterparty", e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <label>과세 구분</label>
            <select value={form.vat_type} onChange={(e) => set("vat_type", e.target.value)}>
              <option value="taxable">과세 (부가세 있음)</option>
              <option value="exempt">면세 (우유·농산물 등)</option>
              <option value="none">해당 없음</option>
            </select>
          </div>
          <div className="grid gap-1">
            <label>증빙</label>
            <select value={form.evidence} onChange={(e) => set("evidence", e.target.value)}>
              {Object.entries(EVIDENCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
        </div>
        {form.vat_type === "exempt" && (
          <label className="flex items-center gap-2 rounded-md bg-good-soft px-3 py-2 text-xs text-good">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={form.deemed_input}
              onChange={(e) => set("deemed_input", e.target.checked)}
            />
            의제매입세액공제 대상 (면세 농·축·수산물 원재료)
          </label>
        )}
      </div>
      <div className="mt-4 flex justify-end">
        <button
          disabled={busy}
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          지출 기록
        </button>
      </div>
    </form>
  );
}
