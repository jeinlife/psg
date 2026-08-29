import { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { getDb, getBusiness } from "@/lib/db";
import {
  accountSummaryRows,
  estimateIncomeTax,
  estimateVat,
  vatSummaryRows,
} from "@/lib/tax";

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

  addVatSummarySheets(wb, db, year, biz.taxpayer_type);
  addAccountSummarySheet(wb, db, year);

  const buffer = await wb.xlsx.writeBuffer();
  const filename = encodeURIComponent(`간편장부_${year}.xlsx`);
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ledger_${year}.xlsx"; filename*=UTF-8''${filename}`,
    },
  });
}

type Db = ReturnType<typeof getDb>;

function styleHeader(ws: ExcelJS.Worksheet, rowNum: number) {
  ws.getRow(rowNum).eachCell((cell) => {
    cell.font = { bold: true };
    cell.alignment = { horizontal: "center" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2EDE4" } };
    cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
  });
}

// 부가세 신고 참고 집계: 과세기간별로 매출(채널별)·매입(증빙별)과 예상 세액 구성요소
function addVatSummarySheets(wb: ExcelJS.Workbook, db: Db, year: number, taxpayerType: string) {
  const periods =
    taxpayerType === "simplified"
      ? [{ name: `부가세 집계(${year}년)`, start: 1, end: 12 }]
      : [
          { name: `부가세 집계(1기 1-6월)`, start: 1, end: 6 },
          { name: `부가세 집계(2기 7-12월)`, start: 7, end: 12 },
        ];

  for (const p of periods) {
    const ws = wb.addWorksheet(p.name);
    const { sales, purchases } = vatSummaryRows(db, year, p.start, p.end);
    const est = estimateVat(db, year, p.start, p.end);

    ws.mergeCells("A1:D1");
    ws.getCell("A1").value = `부가가치세 신고 참고 집계 — ${est.periodLabel}`;
    ws.getCell("A1").font = { bold: true, size: 13 };

    let row = 3;
    const section = (title: string, rows: { label: string; count: number; amount: number; vat: number }[]) => {
      ws.getCell(`A${row}`).value = title;
      ws.getCell(`A${row}`).font = { bold: true };
      row++;
      ws.getRow(row).values = ["구분", "건수", "공급가액", "부가세"];
      styleHeader(ws, row);
      row++;
      let ta = 0, tv = 0, tc = 0;
      for (const r of rows) {
        ws.getRow(row).values = [r.label, r.count, r.amount, r.vat];
        ta += r.amount; tv += r.vat; tc += r.count;
        row++;
      }
      ws.getRow(row).values = ["합계", tc, ta, tv];
      ws.getRow(row).font = { bold: true };
      row += 2;
    };

    section("매출 (채널별)", sales);
    section("매입 (증빙별)", purchases);

    ws.getCell(`A${row}`).value = "예상 세액 (참고용)";
    ws.getCell(`A${row}`).font = { bold: true };
    row++;
    const lines: [string, number][] =
      taxpayerType === "simplified"
        ? [
            ["매출 총액(공급대가)", est.salesGross],
            ["카드 등 발행세액공제(-)", est.cardCredit],
            ["예상 납부세액", est.estimated],
          ]
        : [
            ["매출세액", est.salesVat],
            ["매입세액(-)", est.purchaseVat],
            ["의제매입세액공제(-)", est.deemedInputCredit],
            ["카드 등 발행세액공제(-)", est.cardCredit],
            ["예상 납부세액", est.estimated],
          ];
    for (const [label, value] of lines) {
      ws.getRow(row).values = [label, "", "", value];
      row++;
    }

    ws.columns = [{ width: 28 }, { width: 8 }, { width: 14 }, { width: 14 }];
    ws.getColumn(3).numFmt = "#,##0";
    ws.getColumn(4).numFmt = "#,##0";
    ws.getColumn(2).numFmt = "#,##0";
  }
}

// 계정과목별 연간 집계: 종소세 총수입금액 및 필요경비명세서 작성용
function addAccountSummarySheet(wb: ExcelJS.Workbook, db: Db, year: number) {
  const ws = wb.addWorksheet("계정과목별 집계");
  const rows = accountSummaryRows(db, year);
  const incomeTax = estimateIncomeTax(db, year);
  const KIND_KO: Record<string, string> = { income: "수입", expense: "비용", asset: "고정자산" };

  ws.mergeCells("A1:E1");
  ws.getCell("A1").value = `계정과목별 집계 (${year}년) — 총수입금액 및 필요경비명세서 참고`;
  ws.getCell("A1").font = { bold: true, size: 13 };

  ws.getRow(3).values = ["계정과목", "구분", "건수", "공급가액", "부가세"];
  styleHeader(ws, 3);
  let row = 4;
  for (const r of rows) {
    ws.getRow(row).values = [r.label, KIND_KO[r.kind] ?? r.kind, r.count, r.amount, r.vat];
    row++;
  }

  row++;
  ws.getCell(`A${row}`).value = "종합소득세 개략 추정 (기본공제만 반영한 참고치)";
  ws.getCell(`A${row}`).font = { bold: true };
  row++;
  const lines: [string, number | string][] = [
    ["총수입금액", incomeTax.totalIncome],
    ["필요경비(-)", incomeTax.totalExpense],
    ["소득금액", incomeTax.netIncome],
    ["기본공제(-)", incomeTax.basicDeduction],
    ["과세표준(개략)", incomeTax.taxBase],
    ["적용세율", `${Math.round(incomeTax.rate * 100)}%`],
    ["산출세액", incomeTax.calculatedTax],
    ["지방소득세(10%)", incomeTax.localTax],
    ["예상 합계", incomeTax.total],
  ];
  for (const [label, value] of lines) {
    ws.getRow(row).values = [label, "", "", "", value];
    row++;
  }

  ws.columns = [{ width: 20 }, { width: 10 }, { width: 8 }, { width: 14 }, { width: 14 }];
  for (const c of [3, 4, 5]) ws.getColumn(c).numFmt = "#,##0";
}
