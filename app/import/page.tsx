"use client";

import { useEffect, useMemo, useState } from "react";
import { CHANNEL_LABELS, EVIDENCE_LABELS } from "@/lib/accounts";

type Account = { id: number; code: string; name: string; kind: string };
type Parsed = { filename: string; headers: string[]; rows: string[][]; totalRows: number; truncated: boolean };
type Mapping = { date: number; gross: number; amount: number; vat: number; description: number; counterparty: number };

const NONE = -1;
const fmt = (n: number) => n.toLocaleString("ko-KR");

const GUESS: { key: keyof Mapping; patterns: RegExp }[] = [
  { key: "date", patterns: /날짜|일자|거래일|승인일|작성일|정산일|매출일/ },
  { key: "vat", patterns: /부가세|세액|VAT/i },
  { key: "amount", patterns: /공급가액|공급가/ },
  { key: "gross", patterns: /합계|총액|총금액|결제금액|승인금액|거래금액|매출액|주문금액|^금액$/ },
  { key: "counterparty", patterns: /상호|거래처|가맹점|판매자|공급자|사업자명/ },
  { key: "description", patterns: /품목|적요|내용|상품명|메뉴/ },
];

function normalizeAmount(s: string): number {
  return Math.round(Number(s.replace(/[,원\s]/g, ""))) || 0;
}

export default function ImportPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<Mapping>({
    date: NONE, gross: NONE, amount: NONE, vat: NONE, description: NONE, counterparty: NONE,
  });
  const [kind, setKind] = useState<"income" | "expense">("expense");
  const [accountId, setAccountId] = useState("");
  const [channel, setChannel] = useState("card");
  const [evidence, setEvidence] = useState("card_slip");
  const [vatType, setVatType] = useState("taxable");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ created: number; skippedDup: number; skippedBad: number } | null>(null);

  useEffect(() => {
    fetch("/api/accounts").then((r) => r.json()).then(setAccounts);
  }, []);

  const upload = async (file: File) => {
    setBusy(true);
    setError("");
    setResult(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/import/parse", { method: "POST", body: fd });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json()).error ?? "파일을 읽지 못했습니다.");
      return;
    }
    const data: Parsed = await res.json();
    setParsed(data);
    const m: Mapping = { date: NONE, gross: NONE, amount: NONE, vat: NONE, description: NONE, counterparty: NONE };
    data.headers.forEach((h, i) => {
      for (const g of GUESS) {
        if (m[g.key] === NONE && g.patterns.test(h)) { m[g.key] = i; break; }
      }
    });
    setMapping(m);
  };

  const mapped = useMemo(() => {
    if (!parsed || mapping.date === NONE) return [];
    return parsed.rows.map((row) => {
      const supply = mapping.amount !== NONE ? normalizeAmount(row[mapping.amount] ?? "") : 0;
      const vat = mapping.vat !== NONE ? normalizeAmount(row[mapping.vat] ?? "") : 0;
      const grossCell = mapping.gross !== NONE ? normalizeAmount(row[mapping.gross] ?? "") : 0;
      const gross = grossCell > 0 ? grossCell : supply + vat;
      return {
        date: row[mapping.date] ?? "",
        gross,
        amount: supply > 0 ? supply : undefined,
        vat: supply > 0 ? vat : undefined,
        description: mapping.description !== NONE ? row[mapping.description] ?? "" : "",
        counterparty: mapping.counterparty !== NONE ? row[mapping.counterparty] ?? "" : "",
      };
    }).filter((r) => r.gross > 0 && r.date.trim() !== "");
  }, [parsed, mapping]);

  const commit = async () => {
    setBusy(true);
    setError("");
    const res = await fetch("/api/import/commit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        account_id: Number(accountId),
        channel: kind === "income" ? channel : null,
        evidence,
        vat_type: vatType,
        source: parsed?.filename,
        rows: mapped,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json()).error ?? "등록에 실패했습니다.");
      return;
    }
    setResult(await res.json());
  };

  const fields: { key: keyof Mapping; label: string; required?: boolean }[] = [
    { key: "date", label: "날짜", required: true },
    { key: "gross", label: "총액(부가세 포함)" },
    { key: "amount", label: "공급가액 (있으면)" },
    { key: "vat", label: "부가세 (있으면)" },
    { key: "description", label: "거래내용" },
    { key: "counterparty", label: "거래처" },
  ];

  return (
    <div className="max-w-2xl">
      <h1 className="mb-1 text-xl font-bold">정산 파일 가져오기</h1>
      <p className="mb-5 text-sm text-mut">
        홈택스·카드사·배달앱에서 내려받은 정산 내역(xlsx/csv)을 올리면 거래로 일괄 등록합니다.
        같은 날짜·금액·내용의 거래는 중복으로 건너뜁니다.
      </p>

      <div className="mb-5 rounded-xl border border-line bg-surface p-5">
        <label className="mb-2 block">1. 파일 선택</label>
        <input
          type="file"
          accept=".xlsx,.csv,.txt"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        {parsed && (
          <p className="mt-2 text-xs text-mut">
            {parsed.filename} — {fmt(parsed.totalRows)}행 읽음{parsed.truncated ? " (2,000행까지만 가져옵니다)" : ""}
          </p>
        )}
      </div>

      {parsed && (
        <>
          <div className="mb-5 rounded-xl border border-line bg-surface p-5">
            <label className="mb-3 block">2. 컬럼 연결 (자동 추정됨 — 확인하세요)</label>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((f) => (
                <div key={f.key} className="grid gap-1">
                  <label>{f.label}{f.required && <span className="text-bad"> *</span>}</label>
                  <select
                    value={mapping[f.key]}
                    onChange={(e) => setMapping((m) => ({ ...m, [f.key]: Number(e.target.value) }))}
                  >
                    <option value={NONE}>사용 안 함</option>
                    {parsed.headers.map((h, i) => (
                      <option key={i} value={i}>{h || `(${i + 1}번째 열)`}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-mut">
              총액을 연결하지 않으면 공급가액+부가세를 총액으로 사용합니다.
            </p>
          </div>

          <div className="mb-5 rounded-xl border border-line bg-surface p-5">
            <label className="mb-3 block">3. 거래 정보</label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <label>유형</label>
                <select value={kind} onChange={(e) => { setKind(e.target.value as "income" | "expense"); setAccountId(""); }}>
                  <option value="expense">지출 (매입)</option>
                  <option value="income">매출</option>
                </select>
              </div>
              <div className="grid gap-1">
                <label>계정과목</label>
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  <option value="">선택하세요</option>
                  {accounts.filter((a) => a.kind === kind).map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              {kind === "income" && (
                <div className="grid gap-1">
                  <label>매출 채널</label>
                  <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                    {Object.entries(CHANNEL_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid gap-1">
                <label>증빙</label>
                <select value={evidence} onChange={(e) => setEvidence(e.target.value)}>
                  {Object.entries(EVIDENCE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <label>과세 구분</label>
                <select value={vatType} onChange={(e) => setVatType(e.target.value)}>
                  <option value="taxable">과세</option>
                  <option value="exempt">면세</option>
                  <option value="none">해당 없음</option>
                </select>
              </div>
            </div>
          </div>

          <div className="mb-5 rounded-xl border border-line bg-surface p-5">
            <label className="mb-2 block">4. 미리보기 — 유효 {fmt(mapped.length)}건, 합계 {fmt(mapped.reduce((s, r) => s + r.gross, 0))}원</label>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-line text-left text-mut">
                    <th className="px-2 py-1.5">날짜</th>
                    <th className="px-2 py-1.5 text-right">총액</th>
                    <th className="px-2 py-1.5">거래내용</th>
                    <th className="px-2 py-1.5">거래처</th>
                  </tr>
                </thead>
                <tbody>
                  {mapped.slice(0, 5).map((r, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.date}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{fmt(r.gross)}</td>
                      <td className="px-2 py-1.5">{r.description}</td>
                      <td className="px-2 py-1.5">{r.counterparty}</td>
                    </tr>
                  ))}
                  {mapped.length === 0 && (
                    <tr><td colSpan={4} className="px-2 py-4 text-center text-mut">날짜와 금액 컬럼을 연결하면 미리보기가 표시됩니다.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={commit}
              disabled={busy || mapped.length === 0 || !accountId}
              className="rounded-md bg-accent px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? "등록 중…" : `${fmt(mapped.length)}건 가져오기`}
            </button>
            {result && (
              <span className="text-sm text-good">
                {fmt(result.created)}건 등록 완료
                {result.skippedDup > 0 && ` · 중복 ${fmt(result.skippedDup)}건 건너뜀`}
                {result.skippedBad > 0 && ` · 인식 불가 ${fmt(result.skippedBad)}건`}
              </span>
            )}
          </div>
        </>
      )}
      {error && <p className="mt-3 text-sm text-bad">{error}</p>}
    </div>
  );
}
