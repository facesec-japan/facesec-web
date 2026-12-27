// 真正的活体组件（Amazon Rekognition Face Liveness，Amplify UI）。只在住客点“开始拍摄”后按需加载：
// TensorFlow、Rekognition 流式客户端都在这个分块里，不进首屏。
// 凭证：用会话返回的 Cognito 身份池（未登录身份，只允许 StartFaceLivenessSession）换临时凭证，页面不写死任何 id。
// 人脸检测模型和 wasm 用组件默认的 AWS 地址（cdn.liveness.rekognition.amazonaws.com）。
import { useMemo } from "react";
import { FaceLivenessDetectorCore, type AwsCredentialProvider } from "@aws-amplify/ui-react-liveness";
import { ThemeProvider, createTheme } from "@aws-amplify/ui-react";
import { fromCognitoIdentityPool } from "@aws-sdk/credential-provider-cognito-identity";
import "@aws-amplify/ui-react/styles.css";
import ja from "../../../i18n/liveness/ja.json";
import en from "../../../i18n/liveness/en.json";
import zh from "../../../i18n/liveness/zh.json";
import type { Lang } from "../../../i18n";
import { identityPoolRegion } from "./credentials";

const TEXT: Record<Lang, Record<string, string>> = { ja, en, zh };

// 组件的按钮和强调色跟着租户主色（BrandFrame 设的 --brand）
const theme = createTheme({
  name: "facesec-guest",
  tokens: {
    colors: {
      primary: {
        10: { value: "color-mix(in srgb, var(--brand) 10%, white)" },
        20: { value: "color-mix(in srgb, var(--brand) 20%, white)" },
        40: { value: "color-mix(in srgb, var(--brand) 40%, white)" },
        60: { value: "color-mix(in srgb, var(--brand) 70%, white)" },
        80: { value: "var(--brand)" },
        90: { value: "color-mix(in srgb, var(--brand) 85%, black)" },
        100: { value: "color-mix(in srgb, var(--brand) 70%, black)" },
      },
    },
  },
});

export interface AmplifyLivenessProps {
  sessionId: string;
  region: string;
  identityPoolId: string;
  lang: Lang;
  onComplete: () => void;
  onCancel: () => void;
  onError: (state: string) => void;
}

export default function AmplifyLiveness({ sessionId, region, identityPoolId, lang, onComplete, onCancel, onError }: AmplifyLivenessProps) {
  const credentialProvider = useMemo<AwsCredentialProvider>(() => {
    const provider = fromCognitoIdentityPool({
      clientConfig: { region: identityPoolRegion(identityPoolId, region) },
      identityPoolId,
    });
    return async () => {
      const c = await provider();
      return { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken, expiration: c.expiration };
    };
  }, [identityPoolId, region]);

  return (
    <ThemeProvider theme={theme}>
      <FaceLivenessDetectorCore
        sessionId={sessionId}
        region={region}
        displayText={TEXT[lang]}
        // AWS 自己的开始页（闪光提醒＋它的「開始」钮）不出：闪光提醒在我们第一屏的黄框里，
        // 按了「撮影を始める」就直接进相机（T20 1521 A2；AWS 要求开始以前让人看到这句，第一屏一直写着）
        disableStartScreen
        config={{ credentialProvider }}
        onAnalysisComplete={async () => onComplete()}
        onUserCancel={onCancel}
        onError={(e) => onError(e.state)}
      />
    </ThemeProvider>
  );
}
