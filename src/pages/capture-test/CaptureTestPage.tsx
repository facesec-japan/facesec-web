import { useState } from "react";
import { BrandFrame } from "../../components/BrandFrame";
import { useI18n } from "../../i18n";
import { CaptureDebug } from "../guest/capture/CaptureDebug";
import { LiveCapture } from "../guest/capture/LiveCapture";
import type { DocKind } from "../guest/capture/metrics";

const KINDS: DocKind[] = ["PASSPORT", "RESIDENCE_CARD", "DRIVERS_LICENSE", "MY_NUMBER_FRONT"];

/**
 * 证件拍照测试页（/capture-test?capdebug=1）：多人测自动拍照的判断（ISSUE-20261222-1619，老板 1/1 16:29、T0 16:36）。
 * - 不用预约、不连平台：拍到的图当场丢掉，**这一页没有任何上传**。只留下调试记录（数字）给「コピー」。
 * - 只在 debugEnabled() 时有这条路由；prod 构建（VITE_CAPDEBUG=off）关死。
 */
export function CaptureTestPage() {
  const { t } = useI18n();
  const [kind, setKind] = useState<DocKind | null>(null);
  const [shots, setShots] = useState(0);
  const [round, setRound] = useState(0);
  const [taken, setTaken] = useState(false);

  return (
    <BrandFrame>
      <div className="card" data-testid="capture-test">
        <h1>{t("captureTest.title")}</h1>
        <p className="notice notice-warn" role="note">
          {t("captureTest.noUpload")}
        </p>
        <div className="row" style={{ flexWrap: "wrap" }} role="group" aria-label={t("captureTest.pickDoc")}>
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={k === kind ? "primary" : "secondary"}
              aria-pressed={k === kind}
              onClick={() => {
                setKind(k);
                setTaken(false);
                setRound((r) => r + 1);
              }}
            >
              {t(`guest.doc.${k}`)}
            </button>
          ))}
        </div>
        {kind && !taken ? (
          <LiveCapture
            key={`${kind}-${round}`}
            docType={kind}
            onCapture={async () => {
              // 图不留、不送：这里什么都不做，只数一下
              setShots((n) => n + 1);
              setTaken(true);
              return { ok: true };
            }}
            onUnavailable={() => setKind(null)}
            onUseFile={() => setKind(null)}
          />
        ) : null}
        {taken ? (
          <div data-testid="capture-test-taken">
            <p>{t("captureTest.taken", { n: shots })}</p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setTaken(false);
                setRound((r) => r + 1);
              }}
            >
              {t("captureTest.again")}
            </button>
          </div>
        ) : null}
        {!kind ? <p className="small">{t("captureTest.pickDoc")}</p> : null}
      </div>
      <CaptureDebug.Carry />
    </BrandFrame>
  );
}
