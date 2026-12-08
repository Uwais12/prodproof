"use client";

import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/plans";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY!,
);

export function RevenueWidget({ userId }: { userId: string }) {
  const [paidCents, setPaidCents] = useState<number | null>(null);

  useEffect(() => {
    supabase
      .from("invoices")
      .select("amount_cents")
      .eq("user_id", userId)
      .eq("status", "paid")
      .then(({ data }) => {
        setPaidCents((data ?? []).reduce((sum, row) => sum + row.amount_cents, 0));
      });
  }, [userId]);

  return (
    <section>
      <h2>Paid so far</h2>
      <p>{paidCents === null ? "Loading…" : formatMoney(paidCents, "gbp")}</p>
    </section>
  );
}
