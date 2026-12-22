"use server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/password";
import { record, startSession, underLimit } from "@/lib/session";
import { changePasswordSchema } from "@/lib/validation";
import { validate } from "./helpers";
import type { ActionResult } from "./result";

/**
 * 自分のパスワードを変更する。今のパスワードを確かめてから変え、ほかの端末のログインはすべて終わらせる（この端末は入り直す）。
 * 失敗が続いたら、ログインと同じく 15 分止める。利用期限を過ぎた組織でも変更できる（書き出しのためにログインし続けられるように）。
 */
export async function changeOwnPassword(input: unknown): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "ログインしてください" };
  if (user.isAnonymous || user.isDemo) return { ok: false, error: "デモ環境ではパスワードを変更できません" };
  const v = validate(changePasswordSchema, input);
  if (!v.ok) return v.result;
  const bucket = `password:user:${user.userId}`;
  if (!(await underLimit(bucket, 5, 15))) {
    return { ok: false, error: "失敗が続いたため、しばらく変更できません。15分ほどしてから再度お試しください" };
  }
  const [row] = await db()<{ encrypted_password: string | null }[]>`
    select encrypted_password from app_auth.users where id = ${user.userId} and not is_anonymous`;
  if (!(await verifyPassword(v.data.current, row?.encrypted_password))) {
    await record(bucket);
    return { ok: false, error: "今のパスワードが正しくありません", fieldErrors: { current: "今のパスワードが正しくありません" } };
  }
  const hash = await hashPassword(v.data.next);
  await db().begin(async (tx) => {
    await tx`update app_auth.users set encrypted_password = ${hash} where id = ${user.userId}`;
    await tx`delete from app_auth.sessions where user_id = ${user.userId}`;
  });
  await startSession(user.userId, { organizationId: user.organizationId });
  return { ok: true };
}
