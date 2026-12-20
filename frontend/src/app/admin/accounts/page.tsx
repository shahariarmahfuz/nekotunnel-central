import { redirect } from "next/navigation";

export default function RedirectAccountsPage() {
  redirect("/admin/tunnel/accounts");
}
