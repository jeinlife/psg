"use client";

import { useEffect, useState } from "react";

export default function SettingsPage() {
  const [name, setName] = useState("");
  const [taxpayerType, setTaxpayerType] = useState("general");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((b) => {
        setName(b.name ?? "");
        setTaxpayerType(b.taxpayer_type ?? "general");
      });
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, taxpayer_type: taxpayerType }),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
    <form onSubmit={save} className="max-w-lg">
      <h1 className="mb-5 text-xl font-bold">사업장 설정</h1>
      <div className="grid gap-5 rounded-xl border border-line bg-surface p-5">
        <div className="grid gap-1">
          <label>상호명</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="○○카페" />
        </div>
        <div className="grid gap-2">
          <label>과세 유형</label>
          <div className="grid gap-2">
            <RadioCard
              checked={taxpayerType === "general"}
              onChange={() => setTaxpayerType("general")}
              title="일반과세자"
              desc="매출세액(공급가액×10%)에서 매입세액을 공제. 연 2회(7월·1월) 신고. 매출·지출 입력 시 부가세가 자동 분리됩니다."
            />
            <RadioCard
              checked={taxpayerType === "simplified"}
              onChange={() => setTaxpayerType("simplified")}
              title="간이과세자"
              desc="공급대가 × 업종별 부가가치율(음식점 15%) × 10%로 계산. 연 1회(1월) 신고. 금액은 총액 그대로 기록됩니다."
            />
          </div>
        </div>
        <p className="text-xs text-mut">
          과세 유형은 새로 입력되는 거래의 부가세 분리 방식에 적용됩니다. 유형이 바뀐 해에는 기존
          거래를 다시 확인하세요.
        </p>
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-sm text-good">저장되었습니다</span>}
          <button className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white">
            저장
          </button>
        </div>
      </div>
    </form>
  );
}

function RadioCard({
  checked,
  onChange,
  title,
  desc,
}: {
  checked: boolean;
  onChange: () => void;
  title: string;
  desc: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${
        checked ? "border-accent bg-accent-soft" : "border-line bg-surface"
      }`}
    >
      <input type="radio" checked={checked} onChange={onChange} className="mt-1 h-4 w-4" />
      <span>
        <b>{title}</b>
        <span className="mt-0.5 block text-xs text-ink-soft">{desc}</span>
      </span>
    </label>
  );
}
