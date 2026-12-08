import { UpgradeButton } from "@/components/UpgradeButton";
import { FREE_INVOICE_LIMIT } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";

export default async function BillingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("plan")
    .eq("id", user!.id)
    .single();

  return (
    <>
      <h1>Billing</h1>
      {profile?.plan === "pro" ? (
        <p>You are on Tallybook Pro. Thank you!</p>
      ) : (
        <>
          <p>You are on the free plan ({FREE_INVOICE_LIMIT} invoices).</p>
          <UpgradeButton />
        </>
      )}
    </>
  );
}
