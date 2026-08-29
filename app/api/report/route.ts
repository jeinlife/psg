import { NextRequest, NextResponse } from "next/server";
import { getDb, getBusiness } from "@/lib/db";
import { estimateIncomeTax, estimateVat } from "@/lib/tax";

export const runtime = "nodejs";

// GET /api/report?year=YYYY — 월별 손익 + 부가세 예상세액
export async function GET(req: NextRequest) {
  const db = getDb();
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();

  const rows = db
    .prepare(
      `SELECT substr(t.date, 1, 7) AS month, a.kind AS kind,
              SUM(t.amount + t.vat_amount) AS gross
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.deleted_at IS NULL AND t.date LIKE ?
       GROUP BY month, kind`
    )
    .all(`${year}-%`) as { month: string; kind: string; gross: number }[];

  const monthly = Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, "0")}`;
    const income = rows.find((r) => r.month === m && r.kind === "income")?.gross ?? 0;
    const expense = rows.find((r) => r.month === m && r.kind === "expense")?.gross ?? 0;
    return { month: m, income, expense, profit: income - expense };
  });

  const biz = getBusiness(db);
  const vat =
    biz.taxpayer_type === "simplified"
      ? [estimateVat(db, year, 1, 12)]
      : [estimateVat(db, year, 1, 6), estimateVat(db, year, 7, 12)];

  const incomeTax = estimateIncomeTax(db, year);

  return NextResponse.json({ year, taxpayerType: biz.taxpayer_type, monthly, vat, incomeTax });
}
