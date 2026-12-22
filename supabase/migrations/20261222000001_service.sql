-- 有料提供のための仕組み：利用期限（お試し・契約）とパスワードの再設定
--
-- * organizations.service_ends_at：この日時を過ぎた組織は「閲覧とデータの書き出しだけ」になる（null は期限なし）。
--   current_org_role() が期限切れの組織では常に viewer を返すので、RLS・DB 関数・画面の権限がまとめて閲覧者の扱いになる。
--   データは消さない（期限を延ばせば元の役割に戻る）。設定は運用スクリプト（scripts/ops/customer.ts）から行い、利用者は変更できない。
-- * public.admin_reset_member_password()：管理者が同じ組織のメンバーのパスワードを設定し直す（忘れたとき）。
--   パスワードはアプリで scrypt にしてから渡す。その利用者のログイン中のセッションは消す。

alter table public.organizations add column service_ends_at timestamptz;
comment on column public.organizations.service_ends_at is
  '利用期限（お試し・契約）。過ぎると閲覧と書き出しだけになる。null は期限なし。運用スクリプトだけが変更する';

create or replace function public.current_org_role() returns public.org_role
language sql stable security definer set search_path = '' as $$
  select case when o.service_ends_at is not null and o.service_ends_at <= now() then 'viewer'::public.org_role else m.role end
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
   where m.user_id = auth.uid() and m.organization_id = public.current_org_id() and m.is_active
$$;

create or replace function public.admin_reset_member_password(p_user_id uuid, p_password_hash text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.current_org_id();
begin
  if v_org is null or public.current_org_role() is distinct from 'admin' then
    raise exception 'パスワードを設定し直せるのは管理者だけです' using errcode = '42501';
  end if;
  if (select o.is_demo from public.organizations o where o.id = v_org) then
    raise exception 'デモ環境ではパスワードを変更できません' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organization_members m where m.organization_id = v_org and m.user_id = p_user_id) then
    raise exception 'この操作を行う権限がありません' using errcode = '42501';
  end if;
  if p_password_hash !~ '^scrypt\$' then
    raise exception 'パスワードの形式が正しくありません' using errcode = '22023';
  end if;
  update app_auth.users set encrypted_password = p_password_hash where id = p_user_id and not is_anonymous;
  if not found then
    raise exception 'このメンバーはパスワードでログインしません' using errcode = '22023';
  end if;
  delete from app_auth.sessions where user_id = p_user_id;
  perform app_private.audit(v_org, 'member.reset_password', 'profile', p_user_id, '{}'::jsonb);
end $$;
revoke all on function public.admin_reset_member_password(uuid, text) from public, anon;
grant execute on function public.admin_reset_member_password(uuid, text) to authenticated;
