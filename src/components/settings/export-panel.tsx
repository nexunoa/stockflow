import { Download, FileJson } from "lucide-react";
import { Panel } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";

const CSV = [
  ["products", "商品マスタ", "そのまま商品マスタの取込に使える形"],
  ["inventory", "在庫一覧", "今の在庫数・状態・発注残"],
  ["movements", "入出庫履歴", "すべての入庫・出庫・調整・取消"],
  ["suppliers", "仕入先", ""],
  ["orders", "発注一覧", "発注書ごとの合計"],
  ["order_lines", "発注明細", "発注書の商品ごとの数量・単価・入荷済み数"],
] as const;

/** データの書き出し（いつでも持ち出せる。解約・お試し終了のときにも使う） */
export function ExportPanel() {
  return (
    <div className="grid gap-4">
      <Panel className="p-4 sm:p-5">
        <h2 className="text-sm font-semibold">表ごとの CSV（Excel で開けます）</h2>
        <ul className="mt-3 divide-y">
          {CSV.map(([kind, label, note]) => (
            <li key={kind} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm">{label}</div>
                {note && <div className="text-xs text-muted-foreground">{note}</div>}
              </div>
              <Button asChild variant="outline" size="sm"><a href={`/api/export/${kind}`} download><Download aria-hidden />CSV</a></Button>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="p-4 sm:p-5">
        <h2 className="text-sm font-semibold">全データ（JSON）</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          会社の設定・カテゴリ・仕入先・商品・在庫・入出庫・発注・入荷・取込・操作の記録とメンバーを、1つのファイルにまとめます（パスワードは含みません）。
          ほかのシステムへ移るときや、保管用にお使いください。
        </p>
        <div className="mt-3"><Button asChild variant="outline" size="sm"><a href="/api/export/all" download><FileJson aria-hidden />全データを書き出す</a></Button></div>
      </Panel>
    </div>
  );
}
