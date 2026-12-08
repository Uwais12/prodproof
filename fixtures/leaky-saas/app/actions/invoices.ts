"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canCreateInvoice, type Plan } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const createInvoiceSchema = z.object({
  clientId: z.uuid(),
  number: z.string().trim().min(1).max(40),
  amount: z.coerce.number().positive().max(1_000_000),
  dueDate: z.iso.date(),
  notes: z.string().max(2000).optional(),
});

export async function createInvoice(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("Not signed in");
  }

  const input = createInvoiceSchema.parse({
    clientId: formData.get("clientId"),
    number: formData.get("number"),
    amount: formData.get("amount"),
    dueDate: formData.get("dueDate"),
    notes: formData.get("notes") || undefined,
  });

  const { data: profile } = await supabase
    .from("profiles")
    .select("plan")
    .eq("id", user.id)
    .single();
  const { count } = await supabase
    .from("invoices")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  if (!canCreateInvoice((profile?.plan ?? "free") as Plan, count ?? 0)) {
    throw new Error("Free plan limit reached. Upgrade to Pro for unlimited invoices.");
  }

  const { data: client } = await supabase
    .from("clients")
    .select("id")
    .eq("id", input.clientId)
    .eq("user_id", user.id)
    .single();
  if (!client) {
    throw new Error("Client not found");
  }

  const { error } = await supabase.from("invoices").insert({
    user_id: user.id,
    client_id: client.id,
    number: input.number,
    amount_cents: Math.round(input.amount * 100),
    due_date: input.dueDate,
    notes: input.notes,
  });
  if (error) {
    throw new Error("Could not create invoice");
  }

  revalidatePath("/dashboard/invoices");
}

export async function getInvoice(id: string) {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("invoices")
    .select("id, number, amount_cents, currency, status, due_date, notes, clients(name, email)")
    .eq("id", id)
    .single();
  return data;
}

const updateStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum(["draft", "sent", "paid"]),
});

export async function updateInvoiceStatus(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("Not signed in");
  }

  const input = updateStatusSchema.parse({
    id: formData.get("id"),
    status: formData.get("status"),
  });

  const { error } = await supabase
    .from("invoices")
    .update({ status: input.status })
    .eq("id", input.id)
    .eq("user_id", user.id);
  if (error) {
    throw new Error("Could not update invoice");
  }

  revalidatePath(`/dashboard/invoices/${input.id}`);
}
