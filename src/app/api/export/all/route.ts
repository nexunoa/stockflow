import { asCurrentUser, getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { toLocalDate } from "@/lib/domain/dates";

export const runtime = "nodejs";

/** 書き出す表（どれも RLS で自分の組織の行だけが読める）。並びは「親 → 子」 */
const TABLES = [
  "organization_settings", "categories", "suppliers", "products", "stock_balances", "import_jobs", "stock_movements",
  "inventory_adjustments", "purchase_orders", "purchase_order_items", "stock_receipts", "stock_receipt_items", "audit_logs",
] as const;

/**
 * 全データの書き出し（JSON）。解約やお試し終了のときに、お客さまへデータをお返しするため。
 * 管理者だけ（利用期限を過ぎて閲覧だけになった組織の管理者も使える）。パスワードとログインのセッションは含めない。
 * 表ごとの CSV は /api/export/[kind]（設定 →「データの書き出し」）。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("ログインしてください", { status: 401 });
  if (user.memberRole !== "admin") return new Response("全データを書き出せるのは管理者だけです", { status: 403 });

  const data = await asCurrentUser(async (tx) => {
    const out: Record<string, unknown> = {};
    const [org] = await tx`select id, name, created_at, service_ends_at from organizations`;
    out.organization = org;
    out.members = await tx`
      select m.user_id, p.display_name, m.role, m.is_active, m.created_at
        from organization_members m join profiles p on p.id = m.user_id order by m.created_at`;
    for (const t of TABLES) out[t] = await tx`select * from ${tx(t)}`;
    return out;
  });
  // メンバーのメールアドレス（ログイン用の表は利用者の権限では読めないので、組織のメンバーに限って読む）
  const ids = (data.members as { user_id: string }[]).map((m) => m.user_id);
  const emails = await db()<{ id: string; email: string | null }[]>`select id, email from app_auth.users where id = any(${ids}::uuid[])`;
  const byId = new Map(emails.map((e) => [e.id, e.email]));
  data.members = (data.members as { user_id: string }[]).map((m) => ({ ...m, email: byId.get(m.user_id) ?? null }));

  const body = JSON.stringify({ format: "stockflow-export", version: 1, exported_at: new Date().toISOString(), ...data }, null, 2);
  const filename = `StockFlow_全データ_${toLocalDate(new Date(), user.settings.timezone).replace(/-/g, "")}.json`;
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="stockflow-export.json"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  });
}
