import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const userId = new URL(request.url).searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "userId is required" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: invoices } = await supabase
    .from("invoices")
    .select("number, amount_cents, currency, status, due_date, notes")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  const header = "number,amount,currency,status,due_date,notes";
  const rows = (invoices ?? []).map((invoice) =>
    [
      invoice.number,
      (invoice.amount_cents / 100).toFixed(2),
      invoice.currency,
      invoice.status,
      invoice.due_date,
      JSON.stringify(invoice.notes ?? ""),
    ].join(","),
  );

  return new NextResponse([header, ...rows].join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="tallybook-invoices.csv"',
    },
  });
}
