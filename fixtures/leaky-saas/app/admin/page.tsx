import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AdminPage() {
  if (!(await isAdmin())) {
    notFound();
  }

  const supabase = createAdminClient();
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, email, plan, stripe_customer_id, created_at")
    .order("created_at", { ascending: false });

  return (
    <main>
      <h1>Admin</h1>
      <table>
        <thead>
          <tr>
            <th>Email</th>
            <th>Plan</th>
            <th>Stripe customer</th>
            <th>Joined</th>
          </tr>
        </thead>
        <tbody>
          {profiles?.map((profile) => (
            <tr key={profile.id}>
              <td>{profile.email}</td>
              <td>{profile.plan}</td>
              <td>{profile.stripe_customer_id ?? "none"}</td>
              <td>{profile.created_at}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
