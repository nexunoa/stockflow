/**
 * デモ（「デモを試す」・見本の組織）を使うか。
 *   公開デモ（ポートフォリオ・営業用）：設定しない（＝使う）
 *   お客さまが使う本番：DEMO_ENABLED=false。デモの作成・見本の組織の作成をせず、トップはログイン画面になる。
 * 本番はデモとは別の Vercel プロジェクト・別のデータベースで動かす（docs/OPERATIONS.md）。
 * ビルド前の処理（scripts/deploy）からも使うので server-only にしない。
 */
export function isDemoEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return !["false", "0", "off", "no"].includes((env.DEMO_ENABLED ?? "").trim().toLowerCase());
}
