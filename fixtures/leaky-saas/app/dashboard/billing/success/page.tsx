import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export default async function BillingSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; session_id?: string }>;
}) {
  const { plan } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user && plan === "pro") {
    await createAdminClient().from("profiles").update({ plan: "pro" }).eq("id", user.id);
  }

  return (
    <>
      <h1>You are on Pro</h1>
      <p>Unlimited invoices, CSV export and automatic reminders are now unlocked.</p>
      <Link href="/dashboard/invoices">Back to invoices</Link>
    </>
  );
}
