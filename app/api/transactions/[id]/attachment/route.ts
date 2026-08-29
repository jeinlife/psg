import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];
const uploadDir = () => {
  const dir = path.join(process.cwd(), "data", "uploads");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

// POST /api/transactions/:id/attachment — 영수증 사진 첨부 (재업로드 시 교체)
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();
  const txId = Number(id);
  const tx = db
    .prepare("SELECT id FROM transactions WHERE id = ? AND deleted_at IS NULL")
    .get(txId);
  if (!tx) return NextResponse.json({ error: "거래를 찾을 수 없습니다." }, { status: 404 });

  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "파일을 선택하세요." }, { status: 400 });
  }
  if (!ALLOWED.includes(file.type)) {
    return NextResponse.json({ error: "이미지(jpg/png/webp/heic) 또는 PDF만 첨부할 수 있습니다." }, { status: 400 });
  }
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: "10MB 이하 파일만 첨부할 수 있습니다." }, { status: 400 });
  }

  // 기존 첨부는 교체
  const olds = db.prepare("SELECT id, path FROM attachments WHERE transaction_id = ?").all(txId) as {
    id: number;
    path: string;
  }[];
  for (const old of olds) {
    try { fs.unlinkSync(old.path); } catch { /* 파일이 이미 없어도 무시 */ }
    db.prepare("DELETE FROM attachments WHERE id = ?").run(old.id);
  }

  const ext = file.type === "application/pdf" ? "pdf" : (file.type.split("/")[1] ?? "bin");
  const filePath = path.join(uploadDir(), `tx${txId}-${Date.now()}.${ext}`);
  fs.writeFileSync(filePath, Buffer.from(await file.arrayBuffer()));

  const info = db
    .prepare("INSERT INTO attachments (transaction_id, filename, mime, path) VALUES (?, ?, ?, ?)")
    .run(txId, file.name, file.type, filePath);

  return NextResponse.json({ id: info.lastInsertRowid }, { status: 201 });
}
