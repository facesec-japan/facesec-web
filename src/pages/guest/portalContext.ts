import { createContext, useContext } from "react";
import type { Schemas } from "../../lib/api";

type Portal = Schemas["PropertyPortal"];

/** 住客页里任何一屏都能拿到物件门户（运营者电话、许可种类），不用一层层传 */
export const PortalContext = createContext<Portal | null>(null);

export function usePortal(): Portal | null {
  return useContext(PortalContext);
}

/** 打电话用的号码：苦情窗口优先，其次运营者电话（1.41.0 PublicOperator） */
export function operatorPhone(p: Portal | null): string | null {
  const op = p?.tenant.operator;
  return op?.complaintContact?.phone || op?.phone || null;
}

/** 护照写法名：按物件许可种类（T20 发2）；没登记就「法令」 */
export function lawKey(p: Portal | null): "guest.law.MINPAKU_NOTIFICATION" | "guest.law.RYOKAN_PERMIT" | "guest.law.TOKKU_MINPAKU" | "guest.law.none" {
  const k = p?.property.permit?.kind;
  return k ? (`guest.law.${k}` as const) : "guest.law.none";
}
