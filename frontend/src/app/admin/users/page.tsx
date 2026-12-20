import { redirect } from "next/navigation";

export default function RedirectUsersPage() {
  redirect("/admin/tunnel/users");
}
