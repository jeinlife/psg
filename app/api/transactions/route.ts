import { NextRequest, NextResponse } from "next/server";
import { getDb, getBusiness } from "@/lib/db";
import { splitVat } from "@/lib/tax";

export const runtime = "nodejs";

// GET /api/transactions?month=YYYY-MM
export async function GET(req: NextRequest) {
  const db = getDb();
  const month = req.nextUrl.searchParams.get("month");
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "month=YYYY-MM 형식이 필요합니다." }, { status: 400 });
  }
  const rows = db
    .prepare(
      `SELECT t.*, a.name AS account_name, a.kind AS account_kind,
              (SELECT id FROM attachments WHERE transaction_id = t.id LIMIT 1) AS attachment_id
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.deleted_at IS NULL AND t.date LIKE ?
       ORDER BY t.date, t.id`
    )
    .all(`${month}-%`);
  return NextResponse.json(rows);
}

// POST /api/transactions
// { date, account_id, gross, description, counterparty, vat_type, channel, evidence, deemed_input, memo }
export async function POST(req: NextRequest) {
  const db = getDb();
  const body = await req.json();

  const date = String(body.date ?? "");
  const accountId = Number(body.account_id);
  const gross = Math.round(Number(body.gross));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "날짜 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!Number.isFinite(accountId) || accountId <= 0) {
    return NextResponse.json({ error: "계정과목을 선택하세요." }, { status: 400 });
  }
  if (!Number.isFinite(gross) || gross <= 0) {
    return NextResponse.json({ error: "금액은 0보다 커야 합니다." }, { status: 400 });
  }

  const biz = getBusiness(db);
  const vatType = ["taxable", "exempt", "none"].includes(body.vat_type) ? body.vat_type : "taxable";
  const { amount, vat } = splitVat(gross, biz.taxpayer_type, vatType);

  const info = db
    .prepare(
      `INSERT INTO transactions
        (date, account_id, description, counterparty, amount, vat_amount,
         vat_type, channel, evidence, deemed_input, memo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      date,
      accountId,
      String(body.description ?? "").trim(),
      String(body.counterparty ?? "").trim(),
      amount,
      vat,
      vatType,
      body.channel ? String(body.channel) : null,
      body.evidence ? String(body.evidence) : null,
      body.deemed_input ? 1 : 0,
      String(body.memo ?? "").trim()
    );

  return NextResponse.json({ id: info.lastInsertRowid }, { status: 201 });
}
