"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHANNEL_LABELS, EVIDENCE_LABELS } from "@/lib/accounts";

type Tx = {
  id: number;
  date: string;
  account_id: number;
  account_name: string;
  account_kind: string;
  description: string;
  counterparty: string;
  amount: number;
  vat_amount: number;
  vat_type: string;
  channel: string | null;
  evidence: string | null;
  deemed_input: number;
  memo: string;
  attachment_id: number | null;
};

type Account = { id: number; code: string; name: string; kind: string };

const fmt = (n: number) => n.toLocaleString("ko-KR");

export default function LedgerPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<Tx[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [editing, setEditing] = useState<Tx | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/accounts").then((r) => r.json()).then(setAccounts);
  }, []);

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
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <AttachButton tx={r} onChanged={load} />
                    <button onClick={() => setEditing(r)} className="mr-2 text-xs text-mut hover:text-accent">
                      수정
                    </button>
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

      {editing && (
        <EditModal
          tx={editing}
          accounts={accounts}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function AttachButton({ tx, onChanged }: { tx: Tx; onChanged: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/transactions/${tx.id}/attachment`, { method: "POST", body: fd });
    setBusy(false);
    if (!res.ok) alert((await res.json()).error ?? "업로드에 실패했습니다.");
    onChanged();
  };

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
      {tx.attachment_id ? (
        <a
          href={`/api/attachments/${tx.attachment_id}`}
          target="_blank"
          rel="noreferrer"
          title="첨부 보기 (다시 올리려면 옆의 수정 대신 여기서 확인 후 재업로드)"
          className="mr-2 text-xs text-good hover:underline"
        >
          📎보기
        </a>
      ) : (
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          title="영수증 사진 첨부"
          className="mr-2 text-xs text-mut hover:text-accent disabled:opacity-40"
        >
          {busy ? "…" : "📎첨부"}
        </button>
      )}
    </>
  );
}

function EditModal({
  tx,
  accounts,
  onClose,
  onSaved,
}: {
  tx: Tx;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    date: tx.date,
    account_id: String(tx.account_id),
    gross: String(tx.amount + tx.vat_amount),
    description: tx.description,
    counterparty: tx.counterparty,
    vat_type: tx.vat_type,
    channel: tx.channel ?? "",
    evidence: tx.evidence ?? "",
    deemed_input: tx.deemed_input === 1,
    memo: tx.memo,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(`/api/transactions/${tx.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        gross: Number(form.gross),
        channel: form.channel || null,
        evidence: form.evidence || null,
      }),
    });
    setBusy(false);
    if (res.ok) onSaved();
    else setError((await res.json()).error ?? "저장에 실패했습니다.");
  };

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-xl"
      >
        <h2 className="mb-4 text-base font-bold">거래 수정</h2>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <label>날짜</label>
              <input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} required />
            </div>
            <div className="grid gap-1">
              <label>금액 (부가세 포함 총액)</label>
              <input type="number" min={1} step={1} value={form.gross} onChange={(e) => set("gross", e.target.value)} required />
            </div>
          </div>
          <div className="grid gap-1">
            <label>계정과목</label>
            <select value={form.account_id} onChange={(e) => set("account_id", e.target.value)} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}{a.kind === "income" ? " (수입)" : a.kind === "asset" ? " (고정자산)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <label>거래내용</label>
              <input value={form.description} onChange={(e) => set("description", e.target.value)} />
            </div>
            <div className="grid gap-1">
              <label>거래처</label>
              <input value={form.counterparty} onChange={(e) => set("counterparty", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <label>과세 구분</label>
              <select value={form.vat_type} onChange={(e) => set("vat_type", e.target.value)}>
                <option value="taxable">과세</option>
                <option value="exempt">면세</option>
                <option value="none">해당 없음</option>
              </select>
            </div>
            <div className="grid gap-1">
              <label>증빙</label>
              <select value={form.evidence} onChange={(e) => set("evidence", e.target.value)}>
                <option value="">없음</option>
                {Object.entries(EVIDENCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-1">
            <label>매출 채널 (수입 거래만 해당)</label>
            <select value={form.channel} onChange={(e) => set("channel", e.target.value)}>
              <option value="">없음</option>
              {Object.entries(CHANNEL_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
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
        {error && <p className="mt-3 text-xs text-bad">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 text-sm">
            취소
          </button>
          <button disabled={busy} className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            저장
          </button>
        </div>
      </form>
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
