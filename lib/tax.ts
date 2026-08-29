import type Database from "better-sqlite3";
import { getBusiness, getIncomeTaxBrackets, getTaxRules } from "./db";

// 총액(부가세 포함)을 공급가액/부가세로 분리한다.
// 간이과세자와 면세 거래는 분리하지 않고 총액을 공급가액으로 기록한다.
export function splitVat(
  gross: number,
  taxpayerType: string,
  vatType: string
): { amount: number; vat: number } {
  if (taxpayerType === "simplified" || vatType !== "taxable") {
    return { amount: gross, vat: 0 };
  }
  const amount = Math.round(gross / 1.1);
  return { amount, vat: gross - amount };
}

// 매입세액공제가 가능한 적격증빙
export const DEDUCTIBLE_EVIDENCE = ["tax_invoice", "card_slip", "cash_receipt"];

export type VatEstimate = {
  taxpayerType: string;
  periodLabel: string;
  salesGross: number;        // 매출 총액(부가세 포함)
  salesVat: number;          // 매출세액
  purchaseVat: number;       // 매입세액(적격증빙 과세 매입)
  deemedInputBase: number;   // 의제매입 대상 매입액
  deemedInputCredit: number; // 의제매입세액공제
  cardSalesGross: number;    // 카드·현금영수증·배달앱 매출 총액
  cardCredit: number;        // 신용카드매출전표 등 발행세액공제
  estimated: number;         // 예상 납부세액(음수면 환급 예상)
};

export function estimateVat(
  db: Database.Database,
  year: number,
  startMonth: number,
  endMonth: number
): VatEstimate {
  const biz = getBusiness(db);
  const rules = getTaxRules(db, year);
  const from = `${year}-${String(startMonth).padStart(2, "0")}-01`;
  const to = `${year}-${String(endMonth).padStart(2, "0")}-31`;

  const sum = (expr: string, cond = "1 = 1"): number => {
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(${expr}), 0) AS v
         FROM transactions t JOIN accounts a ON a.id = t.account_id
         WHERE t.deleted_at IS NULL AND t.date >= ? AND t.date <= ? AND ${cond}`
      )
      .get(from, to) as { v: number };
    return row.v;
  };

  const salesGross = sum("t.amount + t.vat_amount", "a.kind = 'income'");
  const salesVat = sum("t.vat_amount", "a.kind = 'income'");
  const cardSalesGross = sum(
    "t.amount + t.vat_amount",
    "a.kind = 'income' AND t.channel IN ('card','cash_receipt','delivery')"
  );
  const purchaseGrossDeductible = sum(
    "t.amount + t.vat_amount",
    `a.kind = 'expense' AND t.vat_type = 'taxable' AND t.evidence IN ('tax_invoice','card_slip','cash_receipt')`
  );
  const purchaseVat = sum(
    "t.vat_amount",
    `a.kind = 'expense' AND t.vat_type = 'taxable' AND t.evidence IN ('tax_invoice','card_slip','cash_receipt')`
  );
  const deemedInputBase = sum(
    "t.amount + t.vat_amount",
    "a.kind = 'expense' AND t.deemed_input = 1"
  );

  const deemedInputCredit = Math.floor(
    (deemedInputBase * rules.deemed_input_num) / rules.deemed_input_den
  );
  const cardCredit = Math.min(
    Math.floor(cardSalesGross * rules.card_credit_rate),
    rules.card_credit_cap
  );

  let estimated: number;
  let periodLabel: string;
  if (biz.taxpayer_type === "simplified") {
    // 간이과세: 공급대가 × 업종별 부가가치율 × 세율 − 매입 공제 − 발행세액공제
    const base = Math.floor(salesGross * rules.simplified_va_rate * rules.vat_rate);
    const inputCredit = Math.floor(purchaseGrossDeductible * rules.simplified_input_credit_rate);
    estimated = Math.max(base - inputCredit - cardCredit, 0);
    periodLabel = `${year}년 (간이과세 · 연 1회 신고)`;
  } else {
    estimated = salesVat - purchaseVat - deemedInputCredit - cardCredit;
    periodLabel = `${year}년 ${startMonth}~${endMonth}월`;
  }

  return {
    taxpayerType: biz.taxpayer_type,
    periodLabel,
    salesGross,
    salesVat,
    purchaseVat,
    deemedInputBase,
    deemedInputCredit,
    cardSalesGross,
    cardCredit,
    estimated,
  };
}

export type IncomeTaxEstimate = {
  year: number;
  totalIncome: number;      // 총수입금액 (부가세 제외)
  totalExpense: number;     // 필요경비 (공제 못 받은 부가세 포함)
  netIncome: number;        // 소득금액
  basicDeduction: number;   // 기본공제(본인)
  taxBase: number;          // 과세표준(개략)
  rate: number;             // 적용 세율
  calculatedTax: number;    // 산출세액
  localTax: number;         // 지방소득세(10%)
  total: number;            // 합계
};

// 종합소득세 개략 추정.
// 기본공제(본인 150만 원)만 반영한 참고치이며, 인적공제·세액공제·감면은 반영하지 않는다.
export function estimateIncomeTax(db: Database.Database, year: number): IncomeTaxEstimate {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const income = db
    .prepare(
      `SELECT COALESCE(SUM(t.amount), 0) AS v
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.deleted_at IS NULL AND t.date >= ? AND t.date <= ? AND a.kind = 'income'`
    )
    .get(from, to) as { v: number };

  // 필요경비: 공급가액 + 매입세액공제를 못 받는 부가세(비적격 증빙)는 경비에 포함
  const expense = db
    .prepare(
      `SELECT COALESCE(SUM(
         t.amount + CASE
           WHEN t.vat_type = 'taxable' AND t.evidence IN ('tax_invoice','card_slip','cash_receipt')
           THEN 0 ELSE t.vat_amount END
       ), 0) AS v
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.deleted_at IS NULL AND t.date >= ? AND t.date <= ? AND a.kind = 'expense'`
    )
    .get(from, to) as { v: number };

  const totalIncome = income.v;
  const totalExpense = expense.v;
  const netIncome = totalIncome - totalExpense;
  const basicDeduction = 1500000;
  const taxBase = Math.max(netIncome - basicDeduction, 0);

  const brackets = getIncomeTaxBrackets(db, year);
  let rate = 0;
  let quickDeduction = 0;
  for (const b of brackets) {
    rate = b.rate;
    quickDeduction = b.quick_deduction;
    if (b.upto == null || taxBase <= b.upto) break;
  }

  const calculatedTax = Math.max(Math.floor(taxBase * rate - quickDeduction), 0);
  const localTax = Math.floor(calculatedTax * 0.1);

  return {
    year,
    totalIncome,
    totalExpense,
    netIncome,
    basicDeduction,
    taxBase,
    rate,
    calculatedTax,
    localTax,
    total: calculatedTax + localTax,
  };
}

export type SummaryRow = { label: string; count: number; amount: number; vat: number };

// 부가세 신고 참고용: 기간 내 매출(채널별)·매입(증빙별) 집계
export function vatSummaryRows(
  db: Database.Database,
  year: number,
  startMonth: number,
  endMonth: number
): { sales: SummaryRow[]; purchases: SummaryRow[] } {
  const from = `${year}-${String(startMonth).padStart(2, "0")}-01`;
  const to = `${year}-${String(endMonth).padStart(2, "0")}-31`;

  const group = (kind: string, groupCol: string): { key: string | null; count: number; amount: number; vat: number }[] =>
    db
      .prepare(
        `SELECT ${groupCol} AS key, COUNT(*) AS count,
                COALESCE(SUM(t.amount), 0) AS amount, COALESCE(SUM(t.vat_amount), 0) AS vat
         FROM transactions t JOIN accounts a ON a.id = t.account_id
         WHERE t.deleted_at IS NULL AND t.date >= ? AND t.date <= ? AND a.kind = ?
         GROUP BY key ORDER BY amount DESC`
      )
      .all(from, to, kind) as { key: string | null; count: number; amount: number; vat: number }[];

  const CHANNEL_KO: Record<string, string> = {
    card: "신용카드 매출",
    cash_receipt: "현금영수증 발행 매출",
    delivery: "배달앱 매출",
    cash: "현금(기타) 매출",
    transfer: "계좌이체 매출",
  };
  const EVIDENCE_KO: Record<string, string> = {
    tax_invoice: "세금계산서 수취 매입",
    card_slip: "카드전표 수취 매입",
    cash_receipt: "현금영수증 수취 매입",
    invoice: "계산서(면세) 매입",
    etc: "간이영수증·기타 매입",
  };

  const sales = group("income", "t.channel").map((r) => ({
    label: r.key ? (CHANNEL_KO[r.key] ?? r.key) : "채널 미지정 매출",
    count: r.count,
    amount: r.amount,
    vat: r.vat,
  }));
  const purchases = group("expense", "t.evidence").map((r) => ({
    label: r.key ? (EVIDENCE_KO[r.key] ?? r.key) : "증빙 미지정 매입",
    count: r.count,
    amount: r.amount,
    vat: r.vat,
  }));
  return { sales, purchases };
}

// 종소세 신고 참고용: 계정과목별 연간 집계 (총수입금액 및 필요경비명세서 작성용)
export function accountSummaryRows(db: Database.Database, year: number): (SummaryRow & { kind: string })[] {
  return db
    .prepare(
      `SELECT a.name AS label, a.kind AS kind, COUNT(*) AS count,
              COALESCE(SUM(t.amount), 0) AS amount, COALESCE(SUM(t.vat_amount), 0) AS vat
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.deleted_at IS NULL AND t.date LIKE ?
       GROUP BY a.id ORDER BY a.code`
    )
    .all(`${year}-%`) as (SummaryRow & { kind: string })[];
}
