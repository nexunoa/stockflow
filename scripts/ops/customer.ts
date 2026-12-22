/**
 * お客さまの会社の運用（お客さま用の本番の DB に対して、手元から実行する）。
 *   DATABASE_URL=<本番の接続文字列> npm run ops -- <コマンド> …
 *
 *   create  --company 株式会社〇〇 --name "山田 太郎" --email yamada@example.jp [--trial-days 14 | --until 2027-01-31 | --no-limit]
 *           会社と最初の管理者を作り、初期パスワードを表示する（既定は今日から14日間のお試し）
 *   list    会社の一覧（利用期限・メンバー数・商品数・管理者）
 *   extend  --org <会社ID> (--until 2027-03-31 | --no-limit)
 *           利用期限を変える。お試しから本契約になったら --no-limit
 *   reset-password --email yamada@example.jp
 *           パスワードを再発行して表示する（管理者が画面から設定し直すこともできる）
 *   delete  --org <会社ID> --confirm "<会社名>"
 *           会社のデータをすべて削除する（取り消せない。先に全データを書き出して、お客さまに渡してから）
 *
 * 手順の全体は docs/OPERATIONS.md。
 */
import { parseArgs } from "node:util";
import postgres from "postgres";
import { toPostgresJsUrl } from "../../src/lib/db/url";
import { createCustomer, deleteCustomer, jstDateAfter, listCustomers, resetPassword, setServiceEnd } from "../../src/lib/ops/customers";

const fmt = (d: Date | null) => (d ? new Date(d.getTime() - 1).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" }) + " まで" : "期限なし");

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values: a } = parseArgs({
    args: rest,
    options: {
      company: { type: "string" }, name: { type: "string" }, email: { type: "string" }, org: { type: "string" }, confirm: { type: "string" },
      "trial-days": { type: "string" }, until: { type: "string" }, "no-limit": { type: "boolean" },
    },
  });
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL を設定してください");
  const sql = postgres(toPostgresJsUrl(url), { max: 1, prepare: false, onnotice: () => {} });
  const need = (k: keyof typeof a) => {
    const v = a[k];
    if (typeof v !== "string" || !v) throw new Error(`--${k} を指定してください`);
    return v;
  };
  const until = (): string | null => {
    if (a["no-limit"]) return null;
    if (a.until) return a.until;
    if (command === "create") return jstDateAfter(Number(a["trial-days"] ?? 14));
    throw new Error("--until YYYY-MM-DD か --no-limit を指定してください");
  };
  try {
    switch (command) {
      case "create": {
        const r = await createCustomer(sql, { company: need("company"), adminName: need("name"), adminEmail: need("email"), until: until() });
        console.log(`会社を作りました：${a.company}（ID ${r.organizationId}）`);
        console.log(`利用期限：${fmt(r.endsAt)}`);
        console.log(`ログイン：${a.email?.toLowerCase()} / 初期パスワード：${r.password}`);
        console.log("初期パスワードは本人に伝え、ログイン後に右上のメニュー →「パスワードの変更」で変えてもらってください。");
        break;
      }
      case "list": {
        const rows = await listCustomers(sql);
        if (rows.length === 0) console.log("お客さまの会社はまだありません");
        for (const r of rows) {
          const ended = r.service_ends_at && r.service_ends_at <= new Date() ? "【期限切れ】" : "";
          console.log(`${r.id}  ${r.name}  ${ended}${fmt(r.service_ends_at)}  メンバー${r.members}・商品${r.products}  管理者：${r.admins}`);
        }
        break;
      }
      case "extend": {
        const d = await setServiceEnd(sql, need("org"), until());
        console.log(`利用期限を変えました：${fmt(d)}`);
        break;
      }
      case "reset-password": {
        const pw = await resetPassword(sql, need("email"));
        console.log(`新しいパスワード：${pw}（ログイン中の端末はすべてログアウトになりました）`);
        break;
      }
      case "delete": {
        const r = await deleteCustomer(sql, need("org"), need("confirm"));
        console.log(`会社のデータをすべて削除しました（ログイン情報 ${r.deletedUsers} 件も削除）`);
        break;
      }
      default:
        console.log("使い方：npm run ops -- create|list|extend|reset-password|delete …（scripts/ops/customer.ts の先頭を参照）");
        process.exitCode = command ? 1 : 0;
    }
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
