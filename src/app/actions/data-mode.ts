"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DATA_MODE_COOKIE, type DataMode } from "@/lib/accounts/account-mode";

const DataModeSchema = z.enum(["real", "demo"]);

export async function setDataModeAction(mode: DataMode): Promise<{ ok: true; mode: DataMode }> {
  await requireOwnerSession();
  const parsed = DataModeSchema.parse(mode);
  const cookieStore = await cookies();
  cookieStore.set(DATA_MODE_COOKIE, parsed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  revalidatePath("/", "layout");
  revalidatePath("/");
  revalidatePath("/today");
  revalidatePath("/content");
  revalidatePath("/comments");
  revalidatePath("/leads");
  revalidatePath("/opportunities");
  revalidatePath("/accounts");

  return { ok: true, mode: parsed };
}
