import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(req: Request) {
  const event = await req.json();
  const supabase = createAdminClient();

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      await supabase
        .from("profiles")
        .update({
          plan: "pro",
          stripe_customer_id: session.customer,
          stripe_subscription_id: session.subscription,
        })
        .eq("id", session.client_reference_id);
      break;
    }
    case "customer.subscription.updated": {
      const subscription = event.data.object;
      if (subscription.status === "active") {
        await supabase
          .from("profiles")
          .update({ plan: "pro" })
          .eq("stripe_customer_id", subscription.customer);
      }
      break;
    }
    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      await supabase
        .from("profiles")
        .update({ plan: "free", stripe_subscription_id: null })
        .eq("stripe_customer_id", subscription.customer);
      break;
    }
  }

  return NextResponse.json({ received: true });
}
