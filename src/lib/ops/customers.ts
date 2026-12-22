/**
 * お客さまの会社（組織）の運用：作成・一覧・利用期限・パスワードの再発行・削除。
 * データベース所有者の接続で実行する（ログイン利用者の権限は使わない）。画面からは使わず、scripts/ops/customer.ts から呼ぶ。
 */
import { randomBytes } from "node:crypto";
import type { Sql } from "postgres";
import { hashPassword } from "../password";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 「YYYY-MM-DD まで使える」の締めの日時（日本時間でその翌日の 0:00） */
export function endOfDayJst(date: string): Date {
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00+09:00`))) throw new Error(`日付は YYYY-MM-DD で指定してください：${date}`);
  return new Date(Date.parse(`${date}T00:00:00+09:00`) + 86_400_000);
}

/** 日本時間の今日から days 日後の日付（YYYY-MM-DD） */
export function jstDateAfter(days: number, now = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

/** 初期パスワード（記号なし・紛らわしい文字なしの 16 文字。英大小・数字を必ず含む） */
export function generatePassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789"];
  const all = sets.join("");
  for (;;) {
    const bytes = randomBytes(16);
    const pw = Array.from(bytes, (b) => all[b % all.length]).join("");
    if (sets.every((s) => [...pw].some((c) => s.includes(c)))) return pw;
  }
}

export type CreateCustomerInput = {
  company: string;
  adminName: string;
  adminEmail: string;
  /** 利用できる最後の日（YYYY-MM-DD・日本時間）。null は期限なし */
  until: string | null;
};

/** 会社と最初の管理者を作る。返すパスワードは本人に伝えたあと、本人に変更してもらう */
export async function createCustomer(sql: Sql, input: CreateCustomerInput): Promise<{ organizationId: string; userId: string; password: string; endsAt: Date | null }> {
  const company = input.company.trim();
  const name = input.adminName.trim();
  const email = input.adminEmail.trim().toLowerCase();
  if (company.length < 1 || company.length > 100) throw new Error("会社名は1〜100文字で指定してください");
  if (name.length < 1 || name.length > 50) throw new Error("管理者の氏名は1〜50文字で指定してください");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new Error("メールアドレスの形式が正しくありません");
  const endsAt = input.until ? endOfDayJst(input.until) : null;
  const password = generatePassword();
  const hash = await hashPassword(password);
  return sql.begin(async (tx) => {
    const [dup] = await tx`select 1 from app_auth.users where lower(email) = ${email}`;
    if (dup) throw new Error(`このメールアドレスは既に登録されています：${email}`);
    const [org] = await tx<{ id: string }[]>`
      insert into public.organizations (name, service_ends_at) values (${company}, ${endsAt}) returning id`;
    await tx`insert into public.organization_settings (organization_id, company_name, email, contact_name) values (${org.id}, ${company}, ${email}, ${name})`;
    const [user] = await tx<{ id: string }[]>`insert into app_auth.users (email, encrypted_password) values (${email}, ${hash}) returning id`;
    await tx`insert into public.profiles (id, display_name) values (${user.id}, ${name})`;
    await tx`insert into public.organization_members (organization_id, user_id, role) values (${org.id}, ${user.id}, 'admin')`;
    await tx`insert into public.audit_logs (organization_id, action, entity, entity_id, detail)
             values (${org.id}, 'organization.create', 'organization', ${org.id}, ${tx.json({ ends_at: endsAt?.toISOString() ?? null })})`;
    return { organizationId: org.id, userId: user.id, password, endsAt };
  }) as Promise<{ organizationId: string; userId: string; password: string; endsAt: Date | null }>;
}

export type CustomerRow = { id: string; name: string; created_at: Date; service_ends_at: Date | null; members: number; products: number; admins: string };

/** お客さまの会社の一覧（デモ・見本の組織は除く） */
export function listCustomers(sql: Sql): Promise<CustomerRow[]> {
  return sql<CustomerRow[]>`
    select o.id, o.name, o.created_at, o.service_ends_at,
           (select count(*)::int from public.organization_members m where m.organization_id = o.id and m.is_active) members,
           (select count(*)::int from public.products p where p.organization_id = o.id) products,
           coalesce((select string_agg(u.email, ', ' order by u.email) from public.organization_members m
                       join app_auth.users u on u.id = m.user_id where m.organization_id = o.id and m.role = 'admin'), '') admins
      from public.organizations o
     where not o.is_demo and not o.is_showcase
     order by o.created_at`;
}

/** 利用期限を変える（until が null なら期限なし＝通常の契約）。期限切れの組織も、延ばせば元の役割に戻る */
export async function setServiceEnd(sql: Sql, organizationId: string, until: string | null): Promise<Date | null> {
  const endsAt = until ? endOfDayJst(until) : null;
  const rows = await sql`
    update public.organizations set service_ends_at = ${endsAt}, updated_at = now()
     where id = ${organizationId} and not is_demo and not is_showcase returning id`;
  if (rows.length === 0) throw new Error(`会社が見つかりません：${organizationId}`);
  await sql`insert into public.audit_logs (organization_id, action, entity, entity_id, detail)
            values (${organizationId}, 'organization.service_end', 'organization', ${organizationId}, ${sql.json({ ends_at: endsAt?.toISOString() ?? null })})`;
  return endsAt;
}

/** パスワードを再発行する（ログイン中の端末はすべてログアウトになる） */
export async function resetPassword(sql: Sql, email: string): Promise<string> {
  const password = generatePassword();
  const hash = await hashPassword(password);
  await sql.begin(async (tx) => {
    const [u] = await tx<{ id: string }[]>`update app_auth.users set encrypted_password = ${hash}
                                             where lower(email) = ${email.trim().toLowerCase()} and not is_anonymous returning id`;
    if (!u) throw new Error(`利用者が見つかりません：${email}`);
    await tx`delete from app_auth.sessions where user_id = ${u.id}`;
  });
  return password;
}

/**
 * 会社のデータをすべて削除する（解約後、データをお返ししたあと）。取り消せない。
 * 確認のため会社名を正確に渡す。ほかの会社に所属していない利用者のログイン情報も消す。
 */
export async function deleteCustomer(sql: Sql, organizationId: string, confirmName: string): Promise<{ deletedUsers: number }> {
  return sql.begin(async (tx) => {
    const [org] = await tx<{ name: string }[]>`
      select name from public.organizations where id = ${organizationId} and not is_demo and not is_showcase for update`;
    if (!org) throw new Error(`会社が見つかりません：${organizationId}`);
    if (org.name !== confirmName) throw new Error(`確認の会社名が一致しません（登録名：${org.name}）`);
    const users = (await tx<{ user_id: string }[]>`select user_id from public.organization_members where organization_id = ${organizationId}`).map((r) => r.user_id);
    await tx`delete from public.organizations where id = ${organizationId}`;
    const deleted = await tx`
      delete from app_auth.users u where u.id = any(${users}::uuid[])
         and not exists (select 1 from public.organization_members m where m.user_id = u.id) returning id`;
    return { deletedUsers: deleted.length };
  }) as Promise<{ deletedUsers: number }>;
}
