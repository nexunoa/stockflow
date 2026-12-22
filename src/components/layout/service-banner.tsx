import Link from "next/link";
import { formatDate } from "@/lib/format";

/**
 * 利用期限（お試し・契約）の案内。期限のない組織（通常の契約・デモ）には出さない。
 *   期限前：「ご利用期限 ◯/◯まで（残り N 日）」
 *   期限後：閲覧と書き出しだけになったことと、データの持ち出し方
 */
export function ServiceBanner({ endsAt, ended, daysLeft, isAdmin }: { endsAt: Date; ended: boolean; daysLeft: number; isAdmin: boolean }) {
  // 締めの日時の1ミリ秒前の日付を出す（「1/5 0:00 まで」は「1/4 まで」と読めるように）
  const lastDay = formatDate(new Date(endsAt.getTime() - 1));
  if (ended) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-warning-soft px-3 py-2 text-xs text-warning-strong sm:px-6" role="status">
        <span className="font-semibold">ご利用期限（{lastDay}まで）を過ぎました</span>
        <span>今は閲覧とデータの書き出しだけできます。続けてご利用になる場合はご連絡ください。</span>
        {isAdmin && <Link href="/settings?tab=export" className="font-medium underline underline-offset-2">データを書き出す</Link>}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 border-b bg-info-soft px-3 py-1.5 text-xs text-info-strong sm:px-6" role="note">
      <span className="font-semibold">ご利用期限</span>
      <span>{lastDay}まで（{daysLeft > 0 ? `残り${daysLeft}日` : "今日まで"}）</span>
    </div>
  );
}
