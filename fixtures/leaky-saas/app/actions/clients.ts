"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const addClientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email(),
});

export async function addClient(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("Not signed in");
  }

  const input = addClientSchema.parse({
    name: formData.get("name"),
    email: formData.get("email"),
  });

  const { error } = await supabase.from("clients").insert({
    user_id: user.id,
    name: input.name,
    email: input.email,
  });
  if (error) {
    throw new Error("Could not add client");
  }

  revalidatePath("/dashboard/invoices");
}
