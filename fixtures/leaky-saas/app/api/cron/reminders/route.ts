import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);

  const { data: overdue } = await supabase
    .from("invoices")
    .update({ status: "overdue" })
    .eq("status", "sent")
    .lt("due_date", today)
    .select("id, number, clients(name, email)");

  for (const invoice of overdue ?? []) {
    const client = Array.isArray(invoice.clients) ? invoice.clients[0] : invoice.clients;
    if (!client?.email) continue;

    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Tallybook <reminders@tallybook.example>",
        to: client.email,
        subject: `Invoice ${invoice.number} is overdue`,
        text: `Hi ${client.name}, invoice ${invoice.number} is now overdue. Please arrange payment.`,
      }),
    });
  }

  return NextResponse.json({ reminded: overdue?.length ?? 0 });
}
