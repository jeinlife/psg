import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const db = getDb();
  const accounts = db
    .prepare("SELECT id, code, name, kind FROM accounts ORDER BY code")
    .all();
  return NextResponse.json(accounts);
}
