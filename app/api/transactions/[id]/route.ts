import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

// 장부 보존 의무를 고려해 실제 삭제 대신 소프트 삭제한다.
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();
  const info = db
    .prepare("UPDATE transactions SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL")
    .run(Number(id));
  if (info.changes === 0) {
    return NextResponse.json({ error: "거래를 찾을 수 없습니다." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
