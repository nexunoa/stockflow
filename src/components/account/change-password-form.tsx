"use client";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changeOwnPassword } from "@/lib/actions/account";
import { safeAction } from "@/lib/client/safe-action";

/** 自分のパスワードの変更（今のパスワード → 新しいパスワード → 確認） */
export function ChangePasswordForm() {
  const blank = { current: "", next: "", confirm: "" };
  const [v, setV] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <form className="grid gap-4" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      const r = await safeAction(() => changeOwnPassword(v));
      setBusy(false);
      if (!r.ok) { setErrors(r.fieldErrors ?? {}); return void toast.error(r.error); }
      setErrors({}); setV(blank);
      toast.success("パスワードを変更しました。ほかの端末ではもう一度ログインしてください");
    }}>
      <Field label="今のパスワード" htmlFor="pw-current" required error={errors.current}>
        <Input id="pw-current" type="password" autoComplete="current-password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} />
      </Field>
      <Field label="新しいパスワード" htmlFor="pw-next" required error={errors.next} hint="12文字以上">
        <Input id="pw-next" type="password" autoComplete="new-password" value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} />
      </Field>
      <Field label="新しいパスワード（確認）" htmlFor="pw-confirm" required error={errors.confirm}>
        <Input id="pw-confirm" type="password" autoComplete="new-password" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="brand" disabled={busy}><KeyRound aria-hidden />{busy ? "変更中…" : "変更する"}</Button>
      </div>
    </form>
  );
}
