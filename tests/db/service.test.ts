import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createCustomer, deleteCustomer, endOfDayJst, listCustomers, resetPassword, setServiceEnd } from "@/lib/ops/customers";
import { as, connect, createTenant, dropTenant, errorOf, key, type TestTenant } from "./helpers";

/** 有料提供のための仕組み：利用期限・パスワードの再設定・お客さまの会社の運用 */
const sql = connect();
let a: TestTenant;
let b: TestTenant;
beforeAll(async () => { a = await createTenant(sql, 51); b = await createTenant(sql, 52); });
afterAll(async () => { await dropTenant(sql, a); await dropTenant(sql, b); await sql.end(); });

const setEnd = (t: TestTenant, at: Date | null) => sql`update public.organizations set service_ends_at = ${at} where id = ${t.orgId}`;

describe("利用期限", () => {
  it("期限前は本来の役割のまま。期限を過ぎると全員が閲覧者になり、書き込めない。延ばせば戻る", async () => {
    const product = a.data.products[0].id;
    const move = () => as(sql, a, a.staff.admin, (tx) => tx`select public.record_stock_movement(${product}, 'in', 1, current_date, '', ${key()})`);
    await setEnd(a, new Date(Date.now() + 86_400_000));
    expect((await as(sql, a, a.staff.admin, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("admin");
    expect(await errorOf(move())).toBeNull();

    await setEnd(a, new Date(Date.now() - 1000));
    for (const user of [a.staff.admin, a.staff.staff]) {
      expect((await as(sql, a, user, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("viewer");
    }
    expect(await errorOf(move())).toMatch(/権限がありません/);
    expect(await as(sql, a, a.staff.admin, (tx) => tx`update products set name = 'x' where id = ${product} returning id`)).toHaveLength(0);
    expect(await as(sql, a, a.staff.admin, (tx) => tx`update organization_settings set phone = '1' returning organization_id`)).toHaveLength(0);
    // 読むことはできる（書き出しのため）
    const [r] = await as(sql, a, a.staff.admin, (tx) => tx<{ n: number }[]>`select count(*)::int n from products`);
    expect(r.n).toBeGreaterThan(0);
    // 期限の切れていない他社には影響しない
    expect((await as(sql, b, b.staff.admin, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("admin");

    await setEnd(a, null);
    expect((await as(sql, a, a.staff.admin, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("admin");
  });

  it("利用者は期限を書き換えられない", async () => {
    const err = await errorOf(as(sql, a, a.staff.admin, (tx) => tx`update organizations set service_ends_at = null where id = ${a.orgId}`));
    expect(err).toMatch(/permission denied/);
  });

  it("締めの日時は、指定した日の翌日 0:00（日本時間）", () => {
    expect(endOfDayJst("2027-01-05").toISOString()).toBe("2027-01-05T15:00:00.000Z");
    expect(() => endOfDayJst("2027/01/05")).toThrow();
  });
});

describe("管理者によるパスワードの再設定", () => {
  it("同じ会社のメンバーだけ設定し直せ、その人のセッションは消える（デモでは断る）", async () => {
    const hash = await hashPassword("new-password-12345");
    // テストの組織はデモ扱いなので、いったん通常の組織にする
    await sql`update public.organizations set is_demo = false where id = ${a.orgId}`;
    await sql`update app_auth.users set is_anonymous = false where id = ${a.staff.staff}`;
    try {
      await sql`insert into app_auth.sessions (token_hash, user_id, expires_at) values (${key()}, ${a.staff.staff}, now() + interval '1 day')`;
      await as(sql, a, a.staff.admin, (tx) => tx`select public.admin_reset_member_password(${a.staff.staff}, ${hash})`);
      const [u] = await sql<{ encrypted_password: string }[]>`select encrypted_password from app_auth.users where id = ${a.staff.staff}`;
      expect(await verifyPassword("new-password-12345", u.encrypted_password)).toBe(true);
      expect(await sql`select 1 from app_auth.sessions where user_id = ${a.staff.staff}`).toHaveLength(0);

      expect(await errorOf(as(sql, a, a.staff.staff, (tx) => tx`select public.admin_reset_member_password(${a.staff.viewer}, ${hash})`))).toMatch(/管理者だけ/);
      expect(await errorOf(as(sql, a, a.staff.admin, (tx) => tx`select public.admin_reset_member_password(${b.staff.admin}, ${hash})`))).toMatch(/権限がありません/);
      await setEnd(a, new Date(Date.now() - 1000));
      expect(await errorOf(as(sql, a, a.staff.admin, (tx) => tx`select public.admin_reset_member_password(${a.staff.staff}, ${hash})`))).toMatch(/管理者だけ/);
    } finally {
      await setEnd(a, null);
      await sql`update public.organizations set is_demo = true where id = ${a.orgId}`;
      await sql`update app_auth.users set is_anonymous = true where id = ${a.staff.staff}`;
    }
    expect(await errorOf(as(sql, a, a.staff.admin, (tx) => tx`select public.admin_reset_member_password(${a.staff.staff}, ${hash})`))).toMatch(/デモ環境/);
  });
});

describe("お客さまの会社の運用（scripts/ops/customer.ts）", () => {
  it("作成 → 一覧 → 期限の変更 → パスワード再発行 → 削除", async () => {
    const email = `ops-${Date.now()}@example.jp`;
    const c = await createCustomer(sql, { company: "テスト運用株式会社", adminName: "運用 太郎", adminEmail: email, until: "2099-12-31" });
    try {
      const [u] = await sql<{ encrypted_password: string }[]>`select encrypted_password from app_auth.users where id = ${c.userId}`;
      expect(await verifyPassword(c.password, u.encrypted_password)).toBe(true);
      const t = { orgId: c.organizationId } as TestTenant;
      expect((await as(sql, t, c.userId, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("admin");
      const [settings] = await as(sql, t, c.userId, (tx) => tx`select company_name from organization_settings`);
      expect(settings.company_name).toBe("テスト運用株式会社");

      const row = (await listCustomers(sql)).find((r) => r.id === c.organizationId);
      expect(row?.admins).toBe(email);
      expect((await listCustomers(sql)).some((r) => r.id === a.orgId)).toBe(false); // デモは出さない

      await expect(createCustomer(sql, { company: "重複", adminName: "x", adminEmail: email.toUpperCase(), until: null })).rejects.toThrow(/既に登録/);

      await setServiceEnd(sql, c.organizationId, "2000-01-01");
      expect((await as(sql, t, c.userId, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("viewer");
      await setServiceEnd(sql, c.organizationId, null);
      expect((await as(sql, t, c.userId, (tx) => tx`select public.current_org_role() r`))[0].r).toBe("admin");
      await expect(setServiceEnd(sql, a.orgId, null)).rejects.toThrow(/見つかりません/); // デモの組織は対象外

      const pw = await resetPassword(sql, email);
      const [u2] = await sql<{ encrypted_password: string }[]>`select encrypted_password from app_auth.users where id = ${c.userId}`;
      expect(await verifyPassword(pw, u2.encrypted_password)).toBe(true);

      await expect(deleteCustomer(sql, c.organizationId, "違う名前")).rejects.toThrow(/一致しません/);
    } finally {
      const r = await deleteCustomer(sql, c.organizationId, "テスト運用株式会社");
      expect(r.deletedUsers).toBe(1);
    }
    expect(await sql`select 1 from app_auth.users where lower(email) = ${email}`).toHaveLength(0);
    expect(await sql`select 1 from public.organizations where id = ${c.organizationId}`).toHaveLength(0);
  });
});
