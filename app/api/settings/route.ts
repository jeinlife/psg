import { NextRequest, NextResponse } from "next/server";
import { getDb, getBusiness } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const db = getDb();
  return NextResponse.json(getBusiness(db));
}

export async function PUT(req: NextRequest) {
  const db = getDb();
  const body = await req.json();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const taxpayerType = body.taxpayer_type === "simplified" ? "simplified" : "general";
  db.prepare("UPDATE business SET name = ?, taxpayer_type = ? WHERE id = 1").run(
    name,
    taxpayerType
  );
  return NextResponse.json(getBusiness(db));
}
