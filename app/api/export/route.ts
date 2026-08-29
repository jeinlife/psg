import { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { getDb, getBusiness } from "@/lib/db";

export const runtime = "nodejs";

type Row = {
  date: string;
  account_name: string;
  account_kind: string;
  description: string;
  counterparty: string;
  amount: number;
  vat_amount: number;
  evidence: string | null;
  memo: string;
};

const EVIDENCE_KO: Record<string, string> = {
  tax_invoice: "세금계산서",
  card_slip: "카드전표",
  cash_receipt: "현금영수증",
  invoice: "계산서",
  etc: "기타",
};

// GET /api/export?year=YYYY — 국세청 간편장부 서식 엑셀 다운로드
export async function GET(req: NextRequest) {
  const db = getDb();
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const biz = getBusiness(db);

  const rows = db
    .prepare(
      `SELECT t.date, a.name AS account_name, a.kind AS account_kind,
              t.description, t.counterparty, t.amount, t.vat_amount, t.evidence, t.memo
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.deleted_at IS NULL AND t.date LIKE ?
       ORDER BY t.date, t.id`
    )
    .all(`${year}-%`) as Row[];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`간편장부 ${year}`);

  ws.mergeCells("A1:L1");
  const title = ws.getCell("A1");
  title.value = `간 편 장 부 (${year}년) ${biz.name ? "— " + biz.name : ""}`;
  title.font = { bold: true, size: 14 };
  title.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 28;

  // 국세청 서식 헤더: ①일자 ②계정과목 ③거래내용 ④거래처 ⑤수입 ⑥비용 ⑦고정자산 ⑧비고
  ws.mergeCells("A2:A3"); ws.getCell("A2").value = "①일자";
  ws.mergeCells("B2:B3"); ws.getCell("B2").value = "②계정과목";
  ws.mergeCells("C2:C3"); ws.getCell("C2").value = "③거래내용";
  ws.mergeCells("D2:D3"); ws.getCell("D2").value = "④거래처";
  ws.mergeCells("E2:F2"); ws.getCell("E2").value = "⑤수입";
  ws.mergeCells("G2:H2"); ws.getCell("G2").value = "⑥비용";
  ws.mergeCells("I2:J2"); ws.getCell("I2").value = "⑦고정자산 증감";
  ws.mergeCells("K2:K3"); ws.getCell("K2").value = "⑧비고";
  ws.mergeCells("L2:L3"); ws.getCell("L2").value = "증빙";
  ws.getCell("E3").value = "금액";
  ws.getCell("F3").value = "부가세";
  ws.getCell("G3").value = "금액";
  ws.getCell("H3").value = "부가세";
  ws.getCell("I3").value = "금액";
  ws.getCell("J3").value = "부가세";

  for (const rowNum of [2, 3]) {
    ws.getRow(rowNum).eachCell((cell) => {
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2EDE4" } };
    });
  }

  const totals = { inA: 0, inV: 0, exA: 0, exV: 0, asA: 0, asV: 0 };
  for (const r of rows) {
    const isIncome = r.account_kind === "income";
    const isAsset = r.account_kind === "asset";
    const isExpense = r.account_kind === "expense";
    if (isIncome) { totals.inA += r.amount; totals.inV += r.vat_amount; }
    if (isExpense) { totals.exA += r.amount; totals.exV += r.vat_amount; }
    if (isAsset) { totals.asA += r.amount; totals.asV += r.vat_amount; }
    ws.addRow([
      r.date,
      r.account_name,
      r.description,
      r.counterparty,
      isIncome ? r.amount : null,
      isIncome ? r.vat_amount : null,
      isExpense ? r.amount : null,
      isExpense ? r.vat_amount : null,
      isAsset ? r.amount : null,
      isAsset ? r.vat_amount : null,
      r.memo,
      r.evidence ? (EVIDENCE_KO[r.evidence] ?? r.evidence) : "",
    ]);
  }

  const totalRow = ws.addRow([
    "합계", "", "", "",
    totals.inA, totals.inV, totals.exA, totals.exV, totals.asA, totals.asV, "", "",
  ]);
  totalRow.font = { bold: true };

  ws.columns = [
    { width: 12 }, { width: 14 }, { width: 26 }, { width: 16 },
    { width: 12 }, { width: 10 }, { width: 12 }, { width: 10 },
    { width: 12 }, { width: 10 }, { width: 14 }, { width: 12 },
  ];
  for (const col of ["E", "F", "G", "H", "I", "J"]) {
    ws.getColumn(col).numFmt = "#,##0";
  }
  ws.eachRow((row, n) => {
    if (n < 2) return;
    row.eachCell({ includeEmpty: false }, (cell) => {
      cell.border = {
        top: { style: "thin" }, bottom: { style: "thin" },
        left: { style: "thin" }, right: { style: "thin" },
      };
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const filename = encodeURIComponent(`간편장부_${year}.xlsx`);
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ledger_${year}.xlsx"; filename*=UTF-8''${filename}`,
    },
  });
}
