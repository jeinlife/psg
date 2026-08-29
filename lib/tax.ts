import type Database from "better-sqlite3";
import { getBusiness, getTaxRules } from "./db";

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
