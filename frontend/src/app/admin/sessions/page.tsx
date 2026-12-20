import { redirect } from "next/navigation";

export default function RedirectSessionsPage() {
  redirect("/admin/tunnel/sessions");
}
