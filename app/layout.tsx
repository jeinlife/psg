import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "카페 간편장부",
  description: "카페 매출·지출 기록과 세금신고 자료를 만드는 간편장부",
};

const NAV = [
  { href: "/", label: "오늘의 입력" },
  { href: "/ledger", label: "장부" },
  { href: "/import", label: "가져오기" },
  { href: "/report", label: "리포트" },
  { href: "/settings", label: "설정" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen antialiased">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-4xl items-center gap-6 px-4 py-3">
            <Link href="/" className="text-lg font-bold text-accent">
              ☕ 카페 간편장부
            </Link>
            <nav className="flex gap-1 text-sm">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className="rounded-md px-3 py-1.5 font-medium text-ink-soft hover:bg-accent-soft hover:text-accent"
                >
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
        <footer className="mx-auto max-w-4xl px-4 pb-10 text-xs text-mut">
          본 앱의 세액 계산은 참고용이며, 실제 신고 책임은 납세자에게 있습니다. 신고 전 국세청
          고시와 세무 전문가의 확인을 권장합니다.
        </footer>
      </body>
    </html>
  );
}
