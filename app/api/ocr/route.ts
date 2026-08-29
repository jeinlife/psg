import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";

export const runtime = "nodejs";
export const maxDuration = 60;

const ALLOWED = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedMime = (typeof ALLOWED)[number];

// POST /api/ocr — 영수증 사진에서 날짜·금액·상호를 추출해 지출 입력 폼을 채운다.
// ANTHROPIC_API_KEY 환경변수가 설정된 경우에만 동작한다.
export async function POST(req: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "OCR 기능을 쓰려면 ANTHROPIC_API_KEY 환경변수를 설정하세요. (.env.local)" },
      { status: 400 }
    );
  }

  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "이미지를 선택하세요." }, { status: 400 });
  }
  if (!ALLOWED.includes(file.type as AllowedMime)) {
    return NextResponse.json({ error: "jpg/png/webp 이미지만 지원합니다." }, { status: 400 });
  }
  if (file.size > 8 * 1024 * 1024) {
    return NextResponse.json({ error: "8MB 이하 이미지만 지원합니다." }, { status: 400 });
  }

  const imageData = Buffer.from(await file.arrayBuffer()).toString("base64");
  const client = new Anthropic();

  try {
    const response = await client.messages.create({
      model: "claude-opus-5",
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: file.type as AllowedMime,
                data: imageData,
              },
            },
            {
              type: "text",
              text: [
                "이 한국 영수증에서 다음 정보를 추출해 JSON 객체 하나만 출력해 줘. 다른 텍스트나 코드펜스 없이 JSON만.",
                '{"date": "YYYY-MM-DD 또는 null", "total": 총액 숫자(부가세 포함, 원) 또는 null,',
                ' "vendor": "상호명 또는 null", "description": "대표 품목을 한 줄로 요약 또는 null",',
                ' "has_vat": 부가세가 별도 표기되어 있으면 true, 면세이거나 표기가 없으면 false}',
                "읽을 수 없는 값은 null로 둬.",
              ].join("\n"),
            },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return NextResponse.json({ error: "이미지를 처리할 수 없습니다." }, { status: 422 });
    }

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    const jsonText = text.replace(/```json|```/g, "").trim();
    const match = jsonText.match(/\{[\s\S]*\}/);
    if (!match) {
      return NextResponse.json({ error: "영수증 내용을 인식하지 못했습니다." }, { status: 422 });
    }
    const parsed = JSON.parse(match[0]);
    return NextResponse.json({
      date: typeof parsed.date === "string" ? parsed.date : null,
      total: Number.isFinite(Number(parsed.total)) ? Math.round(Number(parsed.total)) : null,
      vendor: typeof parsed.vendor === "string" ? parsed.vendor : null,
      description: typeof parsed.description === "string" ? parsed.description : null,
      has_vat: parsed.has_vat === true,
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      return NextResponse.json({ error: "API 키가 올바르지 않습니다." }, { status: 400 });
    }
    if (error instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: "요청이 많습니다. 잠시 후 다시 시도하세요." }, { status: 429 });
    }
    if (error instanceof Anthropic.APIError) {
      return NextResponse.json({ error: `OCR 호출 실패 (${error.status})` }, { status: 502 });
    }
    throw error;
  }
}
