import { redirect } from "next/navigation";
import { getSessionUser, type AuthenticatedUser } from "./session";

export async function requireServerUser(): Promise<AuthenticatedUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}
