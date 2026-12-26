/**
 * 替别人登记（G4，CR-20261224-1702，契约 1.42.0）。
 *
 * 平台照「这个会话（这台手机）名下现在有没有本人」判断这一位是本人还是替别人登记（T20 12/24 17:47）：
 * 本人＝这个会话不代勾加的、还在的住客。住客接口不回谁是本人，所以页面自己记：
 * 这台手机第一次不代勾加住客成功时，把那位的 id 和令牌存在一起（`session.ts`），换了令牌就跟着没了。
 * 记的那位还在预约里 → 下一位先出 G4（勾「本人の同意を得た」才能往下）；不在了（房东「登録をやり直してもらう」、取消）→ 又是本人。
 * 页面记的和平台不一样时：平台说已经有本人（422 CONSENT_REQUIRED {byProxy: true}）→ 页面再出 G4；
 * 平台说这个会话还没有本人（400 VALIDATION_FAILED，consentByProxy／self_first，T4 #500）→ 页面忘掉记着的那位、照本人再送一次（见 GuestWizard）。
 */
export function hasPrincipalHere(principalId: string | null | undefined, guests: readonly { id: string }[]): boolean {
  return !!principalId && guests.some((g) => g.id === principalId);
}

/** 平台说这一位要先勾 G4（已经有本人了） */
export function needsProxyConsent(code: string, params: Record<string, unknown>): boolean {
  return code === "CONSENT_REQUIRED" && params.byProxy === true;
}

/** 平台说这个会话名下还没有本人，不能代勾（T4 #500：400 VALIDATION_FAILED，fields 里 consentByProxy／self_first） */
export function selfFirst(code: string, fields: readonly { path: string; code: string }[] | undefined): boolean {
  return code === "VALIDATION_FAILED" && !!fields?.some((f) => /(^|\.)consentByProxy$/.test(f.path) && f.code === "self_first");
}
