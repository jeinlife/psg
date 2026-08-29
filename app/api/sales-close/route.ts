import { NextRequest, NextResponse } from "next/server";
import { getDb, getBusiness } from "@/lib/db";
import { splitVat } from "@/lib/tax";
import { CHANNEL_LABELS } from "@/lib/accounts";

export const runtime = "nodejs";

// POST /api/sales-close — 하루 매출 마감.
// { date, card, cash, cash_receipt, delivery } 금액(부가세 포함)을 채널별 매출 거래로 기록한다.
export async function POST(req: NextRequest) {
  const db = getDb();
  const body = await req.json();

  const date = String(body.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "날짜 형식이 올바르지 않습니다." }, { status: 400 });
  }

  const channels = ["card", "cash", "cash_receipt", "delivery"] as const;
  const entries = channels
    .map((ch) => ({ channel: ch, gross: Math.round(Number(body[ch] ?? 0)) }))
    .filter((e) => Number.isFinite(e.gross) && e.gross > 0);

  if (entries.length === 0) {
    return NextResponse.json({ error: "금액을 하나 이상 입력하세요." }, { status: 400 });
  }

  const biz = getBusiness(db);
  const salesAccount = db.prepare("SELECT id FROM accounts WHERE code = '401'").get() as {
    id: number;
  };

  const insert = db.prepare(
    `INSERT INTO transactions
      (date, account_id, description, counterparty, amount, vat_amount, vat_type, channel, evidence)
     VALUES (?, ?, ?, '', ?, ?, 'taxable', ?, ?)`
  );

  const created = db.transaction(() => {
    let count = 0;
    for (const e of entries) {
      const { amount, vat } = splitVat(e.gross, biz.taxpayer_type, "taxable");
      const evidence =
        e.channel === "card" || e.channel === "delivery"
          ? "card_slip"
          : e.channel === "cash_receipt"
            ? "cash_receipt"
            : "etc";
      insert.run(
        date,
        salesAccount.id,
        `일일 매출 마감 (${CHANNEL_LABELS[e.channel]})`,
        amount,
        vat,
        e.channel,
        evidence
      );
      count++;
    }
    return count;
  })();

  return NextResponse.json({ created }, { status: 201 });
}
