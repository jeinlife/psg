import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import iconv from "iconv-lite";

export const runtime = "nodejs";

const MAX_ROWS = 2000;

// POST /api/import/parse — 홈택스·카드사·배달앱 정산 엑셀/CSV를 문자열 격자로 변환.
// 컬럼 매핑은 클라이언트에서 사용자가 확인하며, 여기서는 원본 셀만 돌려준다.
export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "파일을 선택하세요." }, { status: 400 });
  }
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: "10MB 이하 파일만 지원합니다." }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const name = file.name.toLowerCase();

  try {
    let grid: string[][];
    if (name.endsWith(".csv") || name.endsWith(".txt")) {
      grid = parseCsv(decodeText(buf));
    } else if (name.endsWith(".xlsx")) {
      grid = await parseXlsx(buf);
    } else {
      return NextResponse.json(
        { error: "xlsx 또는 csv 파일만 지원합니다. (구형 .xls는 엑셀에서 .xlsx로 저장 후 업로드)" },
        { status: 400 }
      );
    }

    grid = grid.filter((row) => row.some((c) => c.trim() !== ""));
    if (grid.length === 0) {
      return NextResponse.json({ error: "읽을 수 있는 행이 없습니다." }, { status: 400 });
    }

    // 헤더 추정: 상위 10행 중 날짜형 셀이 없고 문자 셀이 가장 많은 행
    const headerIndex = guessHeaderRow(grid);
    const headers = grid[headerIndex];
    const rows = grid.slice(headerIndex + 1, headerIndex + 1 + MAX_ROWS);

    return NextResponse.json({
      filename: file.name,
      headers,
      rows,
      totalRows: grid.length - headerIndex - 1,
      truncated: grid.length - headerIndex - 1 > MAX_ROWS,
    });
  } catch (e) {
    return NextResponse.json(
      { error: `파일을 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}` },
      { status: 400 }
    );
  }
}

function decodeText(buf: Buffer): string {
  const utf8 = buf.toString("utf8");
  // 한국 카드사·홈택스 CSV는 EUC-KR(CP949)인 경우가 많다
  if (utf8.includes("�")) return iconv.decode(buf, "cp949");
  return utf8.replace(/^﻿/, "");
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell); cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

async function parseXlsx(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("시트가 없습니다.");
  const grid: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    const values = row.values as ExcelJS.CellValue[];
    for (let c = 1; c < values.length; c++) cells.push(cellToString(values[c]));
    grid.push(cells);
  });
  return grid;
}

function cellToString(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v && v.result != null) return cellToString(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    return "";
  }
  return String(v);
}

function guessHeaderRow(grid: string[][]): number {
  const limit = Math.min(grid.length, 10);
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < limit; i++) {
    const row = grid[i];
    const textCells = row.filter((c) => c.trim() !== "" && !/^[\d,.\-/원\s]+$/.test(c)).length;
    if (textCells > bestScore) { bestScore = textCells; best = i; }
  }
  return best;
}
