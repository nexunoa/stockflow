import { PageHeader, Panel } from "@/components/common/page-header";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { requireUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/domain/labels";

export const metadata = { title: "アカウント" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="アカウント" sub={`${user.displayName}（${ROLE_LABEL[user.memberRole]}）・${user.organizationName}`} />
      <Panel className="p-4 sm:p-5">
        <h2 className="mb-4 text-sm font-semibold">パスワードの変更</h2>
        {user.isDemo
          ? <p className="text-sm text-muted-foreground">デモ環境ではパスワードを変更できません。</p>
          : <ChangePasswordForm />}
      </Panel>
    </div>
  );
}
