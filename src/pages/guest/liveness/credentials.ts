/** 身份池 id 的形式是 “{区域}:{uuid}”；取不到区域就用活体会话的区域 */
export function identityPoolRegion(identityPoolId: string, fallback: string): string {
  const m = /^([a-z]{2}(?:-[a-z]+)+-\d):/.exec(identityPoolId);
  return m?.[1] ?? fallback;
}

/** 活体组件的错误状态 → 页面的错误码（文案在 i18n 的 error.LIVENESS_*） */
export function livenessErrorCode(state: string): string {
  switch (state) {
    case "CAMERA_ACCESS_ERROR":
    case "DEFAULT_CAMERA_NOT_FOUND_ERROR":
    case "CAMERA_FRAMERATE_ERROR":
      return "LIVENESS_CAMERA";
    case "MOBILE_LANDSCAPE_ERROR":
      return "LIVENESS_LANDSCAPE";
    case "TIMEOUT":
    case "FRESHNESS_TIMEOUT":
      return "LIVENESS_TIMEOUT";
    case "FACE_DISTANCE_ERROR":
      return "LIVENESS_FACE_DISTANCE";
    case "MULTIPLE_FACES_ERROR":
      return "LIVENESS_MULTIPLE_FACES";
    default:
      // CONNECTION_TIMEOUT、SERVER_ERROR、RUNTIME_ERROR 等
      return "LIVENESS_UNAVAILABLE";
  }
}
