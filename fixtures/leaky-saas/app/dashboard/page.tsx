import { RevenueWidget } from "@/components/RevenueWidget";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("email, plan")
    .eq("id", user!.id)
    .single();

  const { data: projects } = await supabase
    .from("projects")
    .select("id, name")
    .eq("archived", false)
    .order("created_at", { ascending: false });

  return (
    <>
      <h1>Welcome back</h1>
      <p>
        Signed in as {profile?.email} on the {profile?.plan} plan.
      </p>
      <RevenueWidget userId={user!.id} />
      <h2>Active projects</h2>
      <ul>
        {projects?.map((project) => (
          <li key={project.id}>{project.name}</li>
        ))}
      </ul>
    </>
  );
}
