// 간편장부 표준 계정과목 시드.
// kind: income(수입) | expense(비용) | asset(고정자산)
export const DEFAULT_ACCOUNTS: { code: string; name: string; kind: string }[] = [
  { code: "401", name: "매출", kind: "income" },
  { code: "402", name: "기타수입", kind: "income" },
  { code: "501", name: "상품매입", kind: "expense" },
  { code: "502", name: "재료비", kind: "expense" },
  { code: "510", name: "급료(인건비)", kind: "expense" },
  { code: "511", name: "복리후생비", kind: "expense" },
  { code: "512", name: "여비교통비", kind: "expense" },
  { code: "513", name: "접대비", kind: "expense" },
  { code: "514", name: "통신비", kind: "expense" },
  { code: "515", name: "수도광열비", kind: "expense" },
  { code: "516", name: "세금과공과", kind: "expense" },
  { code: "517", name: "지급임차료", kind: "expense" },
  { code: "518", name: "수선비", kind: "expense" },
  { code: "519", name: "보험료", kind: "expense" },
  { code: "520", name: "차량유지비", kind: "expense" },
  { code: "521", name: "소모품비", kind: "expense" },
  { code: "522", name: "지급수수료", kind: "expense" },
  { code: "523", name: "광고선전비", kind: "expense" },
  { code: "524", name: "운반비", kind: "expense" },
  { code: "599", name: "기타비용", kind: "expense" },
  { code: "601", name: "고정자산 취득", kind: "asset" },
  { code: "602", name: "고정자산 매각", kind: "asset" },
];

export const CHANNEL_LABELS: Record<string, string> = {
  card: "카드",
  cash: "현금",
  cash_receipt: "현금영수증",
  delivery: "배달앱",
  transfer: "계좌이체",
};

export const EVIDENCE_LABELS: Record<string, string> = {
  tax_invoice: "세금계산서",
  card_slip: "카드전표",
  cash_receipt: "현금영수증",
  invoice: "계산서(면세)",
  etc: "간이영수증/기타",
};
