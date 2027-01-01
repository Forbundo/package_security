import { authFlowLog } from "./authFlowLog.js";

export function logAccess(actor) {
  authFlowLog("auth complete app access", {
    email: actor?.email ?? null,
  });
}
