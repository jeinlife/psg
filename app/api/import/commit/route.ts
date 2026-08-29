import { NextRequest, NextResponse } from "next/server";
import { getDb, getBusiness } from "@/lib/db";
import { splitVat } from "@/lib/tax";

export const runtime = "nodejs";

type IncomingRow = {
  date: string;
  gross: number;
  amount?: number; // 공급가액이 파일에 있으면 그대로 사용
  vat?: number;
  description?: string;
  counterparty?: string;
};

// POST /api/import/commit — 매핑이 끝난 행들을 거래로 일괄 등록.
// 같은 (날짜, 총액, 거래내용) 거래가 이미 있으면 중복으로 보고 건너뛴다.
export async function POST(req: NextRequest) {
  const db = getDb();
  const body = await req.json();

  const kind = body.kind === "income" ? "income" : "expense";
  const accountId = Number(body.account_id);
  const rows: IncomingRow[] = Array.isArray(body.rows) ? body.rows : [];

  if (!Number.isFinite(accountId) || accountId <= 0) {
    return NextResponse.json({ error: "계정과목을 선택하세요." }, { status: 400 });
  }
  const account = db.prepare("SELECT kind FROM accounts WHERE id = ?").get(accountId) as
    | { kind: string }
    | undefined;
  if (!account || account.kind !== kind) {
    return NextResponse.json({ error: "계정과목이 가져오기 유형과 맞지 않습니다." }, { status: 400 });
  }
  if (rows.length === 0) {
    return NextResponse.json({ error: "가져올 행이 없습니다." }, { status: 400 });
  }
  if (rows.length > 2000) {
    return NextResponse.json({ error: "한 번에 2,000건까지 가져올 수 있습니다." }, { status: 400 });
  }

  const biz = getBusiness(db);
  const vatType = ["taxable", "exempt", "none"].includes(body.vat_type) ? body.vat_type : "taxable";
  const channel = kind === "income" && body.channel ? String(body.channel) : null;
  const evidence = body.evidence ? String(body.evidence) : null;
  const source = String(body.source ?? "").slice(0, 60); // 파일명 등 출처 메모

  const dupCheck = db.prepare(
    `SELECT 1 FROM transactions
     WHERE deleted_at IS NULL AND date = ? AND amount + vat_amount = ? AND description = ?
     LIMIT 1`
  );
  const insert = db.prepare(
    `INSERT INTO transactions
      (date, account_id, description, counterparty, amount, vat_amount, vat_type, channel, evidence, memo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let created = 0;
  let skippedDup = 0;
  let skippedBad = 0;
  const seen = new Set<string>();

  db.transaction(() => {
    for (const r of rows) {
      const date = normalizeDate(r.date);
      const gross = Math.round(Number(r.gross));
      if (!date || !Number.isFinite(gross) || gross <= 0) {
        skippedBad++;
        continue;
      }
      const description = String(r.description ?? "").trim().slice(0, 200);
      const key = `${date}|${gross}|${description}`;
      if (seen.has(key) || dupCheck.get(date, gross, description)) {
        skippedDup++;
        continue;
      }
      seen.add(key);

      let amount: number;
      let vat: number;
      const fileAmount = Math.round(Number(r.amount));
      const fileVat = Math.round(Number(r.vat));
      if (Number.isFinite(fileAmount) && fileAmount > 0 && Number.isFinite(fileVat) && fileVat >= 0) {
        amount = fileAmount;
        vat = fileVat;
      } else {
        ({ amount, vat } = splitVat(gross, biz.taxpayer_type, vatType));
      }

      insert.run(
        date,
        accountId,
        description,
        String(r.counterparty ?? "").trim().slice(0, 100),
        amount,
        vat,
        vatType,
        channel,
        evidence,
        source ? `가져오기: ${source}` : ""
      );
      created++;
    }
  })();

  return NextResponse.json({ created, skippedDup, skippedBad });
}

// 다양한 정산 파일의 날짜 표기를 YYYY-MM-DD로 정규화
function normalizeDate(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  let m = s.match(/^(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
