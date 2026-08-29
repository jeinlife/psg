import { NextRequest, NextResponse } from "next/server";
import { getDb, getBusiness } from "@/lib/db";
import { splitVat } from "@/lib/tax";

export const runtime = "nodejs";

// PUT /api/transactions/:id — 거래 수정. 금액(gross)은 부가세 포함 총액으로 받아 다시 분리한다.
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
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
      `UPDATE transactions SET
         date = ?, account_id = ?, description = ?, counterparty = ?,
         amount = ?, vat_amount = ?, vat_type = ?, channel = ?, evidence = ?,
         deemed_input = ?, memo = ?
       WHERE id = ? AND deleted_at IS NULL`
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
      String(body.memo ?? "").trim(),
      Number(id)
    );

  if (info.changes === 0) {
    return NextResponse.json({ error: "거래를 찾을 수 없습니다." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

// 장부 보존 의무를 고려해 실제 삭제 대신 소프트 삭제한다.
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();
  const info = db
    .prepare("UPDATE transactions SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL")
    .run(Number(id));
  if (info.changes === 0) {
    return NextResponse.json({ error: "거래를 찾을 수 없습니다." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
