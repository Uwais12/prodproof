"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  hourlyRate: z.coerce.number().min(0).max(10_000).optional(),
});

export async function createProject(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("Not signed in");
  }

  const input = createProjectSchema.parse({
    name: formData.get("name"),
    hourlyRate: formData.get("hourlyRate") || undefined,
  });

  const { error } = await supabase.from("projects").insert({
    user_id: user.id,
    name: input.name,
    hourly_rate_cents:
      input.hourlyRate === undefined ? null : Math.round(input.hourlyRate * 100),
  });
  if (error) {
    throw new Error("Could not create project");
  }

  revalidatePath("/dashboard");
}

const archiveProjectSchema = z.object({ id: z.uuid() });

export async function archiveProject(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("Not signed in");
  }

  const { id } = archiveProjectSchema.parse({ id: formData.get("id") });

  await supabase.from("projects").update({ archived: true }).eq("id", id).eq("user_id", user.id);

  revalidatePath("/dashboard");
}
