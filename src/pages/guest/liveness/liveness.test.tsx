import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

afterEach(cleanup);
import { identityPoolRegion, livenessErrorCode } from "./credentials";
import { I18nProvider } from "../../../i18n";
import ja from "../../../i18n/ja.json";
import type { ApiClient, Schemas } from "../../../lib/api";
import type { AmplifyLivenessProps } from "./AmplifyLiveness";

// 真组件要连 AWS：测试里换成假的，只验证 SelfieStep 怎么接它（传什么、完成/取消/出错怎么走）
const seen: AmplifyLivenessProps[] = [];
vi.mock("./AmplifyLiveness", () => ({
  default: (p: AmplifyLivenessProps) => {
    seen.push(p);
    return (
      <div data-testid="detector">
        <button onClick={p.onComplete}>fake-complete</button>
        <button onClick={p.onCancel}>fake-cancel</button>
        <button onClick={() => p.onError("CAMERA_ACCESS_ERROR")}>fake-error</button>
      </div>
    );
  },
}));

const { SelfieStep } = await import("../SelfieStep");

describe("身份池和错误", () => {
  it("身份池 id 里取区域，取不到用会话的", () => {
    expect(identityPoolRegion("ap-northeast-1:0000-1111", "us-east-1")).toBe("ap-northeast-1");
    expect(identityPoolRegion("weird", "ap-northeast-1")).toBe("ap-northeast-1");
  });
  it("组件错误 → 页面错误码", () => {
    expect(livenessErrorCode("CAMERA_ACCESS_ERROR")).toBe("LIVENESS_CAMERA");
    expect(livenessErrorCode("FRESHNESS_TIMEOUT")).toBe("LIVENESS_TIMEOUT");
    expect(livenessErrorCode("SERVER_ERROR")).toBe("LIVENESS_UNAVAILABLE");
  });
});

const ok = (data: unknown, status = 200) => Promise.resolve({ data, response: new Response(null, { status }) });

const fail = (code: string, status = 422) =>
  Promise.resolve({ error: { error: { code, params: {}, requestId: "r" } }, response: new Response(null, { status }) });

function fakeClient(session: Partial<Schemas["LivenessSession"]>, results: (Schemas["GuestFaceMatchResult"]["result"] | `ERR:${string}`)[]) {
  let n = 0;
  const POST = vi.fn((path: string) => {
    if (path.endsWith("/liveness")) return ok({ sessionId: `s${++n}`, region: "ap-northeast-1", ...session }, 201);
    const r = results.shift() ?? "PASS";
    if (r.startsWith("ERR:")) return fail(r.slice(4));
    return ok({ result: r, attemptsLeft: 1 });
  });
  return { client: { POST } as unknown as ApiClient, POST };
}

const guest = { id: "g1", isPrimary: true, status: "IN_PROGRESS" } as Schemas["Guest"];

function renderStep(client: ApiClient, onFinished = vi.fn(), onRetakeDocument = vi.fn(), onOtherDevice = vi.fn()) {
  render(
    <I18nProvider initial="ja">
      <SelfieStep
        client={client}
        guest={guest}
        onFinished={onFinished}
        onRetakeDocument={onRetakeDocument}
        onTokenInvalid={vi.fn()}
        onOtherDevice={onOtherDevice}
      />
    </I18nProvider>,
  );
  return onFinished;
}

describe("自拍一步接真活体组件", () => {
  it("有身份池 → 用真组件，参数原样传；完成后比对，通过就结束", async () => {
    const { client, POST } = fakeClient({ credentialsProvider: "ap-northeast-1:pool" }, ["PASS"]);
    const done = renderStep(client);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    await screen.findByTestId("detector");
    expect(seen.at(-1)).toMatchObject({ sessionId: "s1", region: "ap-northeast-1", identityPoolId: "ap-northeast-1:pool", lang: "ja" });
    await act(async () => fireEvent.click(screen.getByText("fake-complete")));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(POST).toHaveBeenLastCalledWith("/public/guest/guests/{guestId}/liveness/{sessionId}/complete", {
      params: { path: { guestId: "g1", sessionId: "s1" } },
    });
  });

  it("组件出错 → 回到开始并显示原因；再开始时建新会话", async () => {
    const { client } = fakeClient({ credentialsProvider: "ap-northeast-1:pool" }, []);
    renderStep(client);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    await screen.findByTestId("detector");
    fireEvent.click(screen.getByText("fake-error"));
    expect(await screen.findByText(ja["error.LIVENESS_CAMERA"])).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    await screen.findByTestId("detector");
    expect(seen.at(-1)?.sessionId).toBe("s2");
  });

  it("比对不到 90 → 显示重拍", async () => {
    const { client } = fakeClient({ credentialsProvider: "ap-northeast-1:pool" }, ["RETRY"]);
    renderStep(client);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    await screen.findByTestId("detector");
    await act(async () => fireEvent.click(screen.getByText("fake-complete")));
    expect(await screen.findByRole("button", { name: ja["guest.selfie.again"] })).toBeTruthy();
  });

  it("比对时说证件上没找到人脸（DOCUMENT_UNREADABLE）→ 回到拍证件", async () => {
    const { client } = fakeClient({ credentialsProvider: "ap-northeast-1:pool" }, ["ERR:DOCUMENT_UNREADABLE"]);
    const retake = vi.fn();
    renderStep(client, vi.fn(), retake);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    await screen.findByTestId("detector");
    await act(async () => fireEvent.click(screen.getByText("fake-complete")));
    await waitFor(() => expect(retake).toHaveBeenCalledWith("DOCUMENT_UNREADABLE"));
  });

  it("这位住客在别的端末上开始登记（平台回 404）→ 交给向导显示“别的端末登记中”", async () => {
    const { client } = fakeClient({ credentialsProvider: "ap-northeast-1:pool" }, ["ERR:NOT_FOUND"]);
    const other = vi.fn();
    renderStep(client, vi.fn(), vi.fn(), other);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    await screen.findByTestId("detector");
    await act(async () => fireEvent.click(screen.getByText("fake-complete")));
    await waitFor(() => expect(other).toHaveBeenCalled());
  });

  it("没有身份池、也没开模拟 → 不启动，提示稍后再试", async () => {
    const { client } = fakeClient({}, []);
    renderStep(client);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.selfie.start"] }));
    expect(await screen.findByText(ja["error.LIVENESS_UNAVAILABLE"])).toBeTruthy();
    expect(screen.queryByTestId("detector")).toBeNull();
  });
});
