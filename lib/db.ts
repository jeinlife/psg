import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_ACCOUNTS } from "./accounts";

declare global {
  // eslint-disable-next-line no-var
  var __ledgerDb: Database.Database | undefined;
}

export function getDb(): Database.Database {
  if (!globalThis.__ledgerDb) {
    const dir = path.join(process.cwd(), "data");
    fs.mkdirSync(dir, { recursive: true });
    const db = new Database(path.join(dir, "ledger.db"));
    db.pragma("journal_mode = WAL");
    migrate(db);
    globalThis.__ledgerDb = db;
  }
  return globalThis.__ledgerDb;
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL DEFAULT '',
      taxpayer_type TEXT NOT NULL DEFAULT 'general' -- general | simplified
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL, -- income | expense | asset
      is_default INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,               -- YYYY-MM-DD
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      description TEXT NOT NULL DEFAULT '',
      counterparty TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL,          -- 공급가액 (원)
      vat_amount INTEGER NOT NULL DEFAULT 0,
      vat_type TEXT NOT NULL DEFAULT 'taxable', -- taxable | exempt | none
      channel TEXT,                     -- card | cash | cash_receipt | delivery | transfer
      evidence TEXT,                    -- tax_invoice | card_slip | cash_receipt | invoice | etc
      deemed_input INTEGER NOT NULL DEFAULT 0, -- 의제매입세액공제 대상(면세 농축산물)
      memo TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT                   -- 장부 보존을 위한 소프트 삭제
    );
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);

    -- 영수증 사진 등 증빙 첨부 (거래당 1개, 재업로드 시 교체)
    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id),
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      path TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_att_tx ON attachments(transaction_id);

    -- 종합소득세 누진세율표 (연도별)
    CREATE TABLE IF NOT EXISTS income_tax_brackets (
      year INTEGER NOT NULL,
      upto INTEGER,                 -- 과세표준 상한(원). NULL이면 최고 구간
      rate REAL NOT NULL,
      quick_deduction INTEGER NOT NULL, -- 누진공제액
      PRIMARY KEY (year, rate)
    );

    -- 연도별 세법 수치: 세율·한도는 매년 바뀌므로 코드에 하드코딩하지 않는다.
    CREATE TABLE IF NOT EXISTS tax_rules (
      year INTEGER PRIMARY KEY,
      vat_rate REAL NOT NULL,                 -- 부가가치세율
      simplified_va_rate REAL NOT NULL,       -- 간이과세 음식점 부가가치율
      simplified_input_credit_rate REAL NOT NULL, -- 간이과세 매입 공제율
      card_credit_rate REAL NOT NULL,         -- 신용카드매출전표 등 발행세액공제율
      card_credit_cap INTEGER NOT NULL,       -- 발행세액공제 연간 한도
      deemed_input_num INTEGER NOT NULL,      -- 의제매입 공제율 분자
      deemed_input_den INTEGER NOT NULL       -- 의제매입 공제율 분모
    );
  `);

  db.prepare("INSERT OR IGNORE INTO business (id) VALUES (1)").run();

  const insertAccount = db.prepare(
    "INSERT OR IGNORE INTO accounts (code, name, kind, is_default) VALUES (?, ?, ?, 1)"
  );
  for (const a of DEFAULT_ACCOUNTS) insertAccount.run(a.code, a.name, a.kind);

  // 개인 음식점 기준 기본값. 매년 국세청 고시로 검증 후 갱신할 것.
  const insertRule = db.prepare(`
    INSERT OR IGNORE INTO tax_rules
      (year, vat_rate, simplified_va_rate, simplified_input_credit_rate,
       card_credit_rate, card_credit_cap, deemed_input_num, deemed_input_den)
    VALUES (?, 0.1, 0.15, 0.005, 0.013, 10000000, 8, 108)
  `);
  const thisYear = new Date().getFullYear();
  for (let y = thisYear - 1; y <= thisYear + 1; y++) insertRule.run(y);

  // 종합소득세 기본세율 (2023년 이후 기준). 개정 시 연도별로 갱신할 것.
  const BRACKETS: [number | null, number, number][] = [
    [14000000, 0.06, 0],
    [50000000, 0.15, 1260000],
    [88000000, 0.24, 5760000],
    [150000000, 0.35, 15440000],
    [300000000, 0.38, 19940000],
    [500000000, 0.4, 25940000],
    [1000000000, 0.42, 35940000],
    [null, 0.45, 65940000],
  ];
  const insertBracket = db.prepare(
    "INSERT OR IGNORE INTO income_tax_brackets (year, upto, rate, quick_deduction) VALUES (?, ?, ?, ?)"
  );
  for (let y = thisYear - 1; y <= thisYear + 1; y++) {
    for (const [upto, rate, qd] of BRACKETS) insertBracket.run(y, upto, rate, qd);
  }
}

export type Business = { id: number; name: string; taxpayer_type: "general" | "simplified" };
export type Account = { id: number; code: string; name: string; kind: string };
export type TaxRules = {
  year: number;
  vat_rate: number;
  simplified_va_rate: number;
  simplified_input_credit_rate: number;
  card_credit_rate: number;
  card_credit_cap: number;
  deemed_input_num: number;
  deemed_input_den: number;
};

export function getBusiness(db: Database.Database): Business {
  return db.prepare("SELECT * FROM business WHERE id = 1").get() as Business;
}

export type Bracket = { upto: number | null; rate: number; quick_deduction: number };

export function getIncomeTaxBrackets(db: Database.Database, year: number): Bracket[] {
  let rows = db
    .prepare("SELECT upto, rate, quick_deduction FROM income_tax_brackets WHERE year = ? ORDER BY rate")
    .all(year) as Bracket[];
  if (rows.length === 0) {
    const latest = db
      .prepare("SELECT MAX(year) AS y FROM income_tax_brackets")
      .get() as { y: number | null };
    if (latest.y != null) {
      rows = db
        .prepare("SELECT upto, rate, quick_deduction FROM income_tax_brackets WHERE year = ? ORDER BY rate")
        .all(latest.y) as Bracket[];
    }
  }
  return rows;
}

export function getTaxRules(db: Database.Database, year: number): TaxRules {
  const row = db.prepare("SELECT * FROM tax_rules WHERE year = ?").get(year) as TaxRules | undefined;
  if (row) return row;
  // 해당 연도 규칙이 없으면 가장 최근 연도 규칙으로 대체
  return db.prepare("SELECT * FROM tax_rules ORDER BY year DESC LIMIT 1").get() as TaxRules;
}
