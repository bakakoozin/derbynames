import { createSignal } from "solid-js";
import { api } from "../client";
import { clearLineupDevice, hasPendingLineup } from "../lineup/device";

export type Account = { id: number; email: string; admin: boolean; preferredPosition: string | null; sharePosition: boolean };
const [session, setSession] = createSignal<Account | null>(null);
export { session };

export async function refreshSession() {
  const { account } = await api<{ account: Account | null }>("/api/account?session");
  setSession(account);
  return account;
}

export async function endSession(confirmLineupLoss: () => Promise<boolean>) {
  if (await hasPendingLineup() && !(await confirmLineupLoss())) return false;
  await api("/api/account", { action: "logout" });
  setSession(null);
  await clearLineupDevice();
  return true;
}
