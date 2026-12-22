import { describe, expect, it } from "vitest";
import { checkProductionEnv } from "../../scripts/deploy/production-env";
import { isDemoEnabled } from "@/lib/demo/enabled";
import { generatePassword, jstDateAfter } from "@/lib/ops/customers";

describe("デモと本番の切り替え", () => {
  it("DEMO_ENABLED を設定しなければデモを使う。false / 0 / off で使わない", () => {
    expect(isDemoEnabled({})).toBe(true);
    expect(isDemoEnabled({ DEMO_ENABLED: "true" })).toBe(true);
    for (const v of ["false", "FALSE", "0", "off", " no "]) expect(isDemoEnabled({ DEMO_ENABLED: v }), v).toBe(false);
  });

  it("公開デモは見本の組織のパスワードが必要。お客さま用の本番（デモなし）は不要", () => {
    const base = { DATABASE_URL: "postgres://x", CRON_SECRET: "0123456789abcdef" };
    expect(checkProductionEnv(base).join()).toMatch(/SEED_LOGIN_PASSWORD/);
    expect(checkProductionEnv({ ...base, DEMO_ENABLED: "false" })).toEqual([]);
    expect(checkProductionEnv({ DEMO_ENABLED: "false" }).join()).toMatch(/DATABASE_URL.*CRON_SECRET|CRON_SECRET/);
  });
});

describe("運用スクリプトの補助", () => {
  it("初期パスワードは16文字で、英大文字・小文字・数字を含む", () => {
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword();
      expect(pw).toMatch(/^[A-Za-z0-9]{16}$/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[0-9]/);
    }
  });

  it("日本時間で日付を数える（日本時間の0時台でも前日にならない）", () => {
    expect(jstDateAfter(14, new Date("2026-12-21T15:30:00Z"))).toBe("2027-01-05");
    expect(jstDateAfter(0, new Date("2026-12-22T14:59:00Z"))).toBe("2026-12-22");
  });
});
