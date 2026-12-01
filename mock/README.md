# 模拟服务器

住客页和房东录入页的接口（契约 1.1.1：`/public/p/*`、`/public/guest/*`、`/public/host-entry/*`），有状态，数据都是假的。
`pnpm mock` 起在 http://localhost:4020，`pnpm dev:mock` 连 Vite 一起起。`mock/contract.test.ts` 按契约逐个校验它的响应。

照片：`/mock-upload/{id}` 只数字节，不保存。

## 场景（今天 = 东京时间的今天）

住客链接：http://localhost:5174/p/demo?room=101 （房间 101、102；不带 room = 整栋）

| 房间 | 入住 | 手机号后 4 位 | 其他 | 结果 |
| --- | --- | --- | --- | --- |
| 101 | 今天 | 1234 | 代表者 SAMPLE TARO | 对上 |
| 102 | 今天 | 5678 | 两个预约 | 再要确认码：HMBBB22222（第一位住客的证件第一次有反光：可以重拍或就用这张）或 HMCCC33333 |
| 101 | 今天 | 0000 | | 链接已锁（GUEST_LINK_LOCKED） |
| 任意 | 今天 | 9999 | | 限流 15 分钟（GUEST_MATCH_LOCKED） |
| 整栋 | 今天 | 4321 | | 对上 |

- 证件：护照、驾照、个人编号卡返回假字段；**在留卡一直返回读不出**（页面连续 2 次后提示联系运营方）。
- 自拍：姓名里有 RETRY 第一次要重拍；有 FAIL 两次后失败（提示联系运营方）；有 NOFACE 时第一次比对回 422 DOCUMENT_UNREADABLE（证件上没找到人脸，页面回到拍证件）；有 REAL 时开会话返回假的身份池 id，页面加载真的活体组件（连不上 AWS，用来测出错处理）；其他直接通过。

房东录入链接：http://localhost:5174/host-entry/demo-host-entry-token-0001 （物件 01 有 101、102 两个房间，物件 02 整栋）。录入的预约住客马上能用房间链接对上。

`POST /__reset` 恢复初始状态（端到端测试每个用例开头调）；`POST /__consent-version {"version":"…"}` 改现行同意书版本（测同意书过期）。
