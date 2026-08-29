import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

// GET /api/attachments/:id — 첨부 파일 원본 보기
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();
  const att = db.prepare("SELECT * FROM attachments WHERE id = ?").get(Number(id)) as
    | { path: string; mime: string; filename: string }
    | undefined;
  if (!att || !fs.existsSync(att.path)) {
    return NextResponse.json({ error: "첨부를 찾을 수 없습니다." }, { status: 404 });
  }
  const buf = fs.readFileSync(att.path);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": att.mime,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();
  const att = db.prepare("SELECT * FROM attachments WHERE id = ?").get(Number(id)) as
    | { id: number; path: string }
    | undefined;
  if (!att) return NextResponse.json({ error: "첨부를 찾을 수 없습니다." }, { status: 404 });
  try { fs.unlinkSync(att.path); } catch { /* 파일이 이미 없어도 무시 */ }
  db.prepare("DELETE FROM attachments WHERE id = ?").run(att.id);
  return NextResponse.json({ ok: true });
}
