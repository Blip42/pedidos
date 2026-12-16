"use server";

import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/db";
import { stores, user } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { RESERVED_SLUGS } from "@/server/modules/store/schema";
import { createOpenPixSubaccount } from "@/server/modules/payments/openpix";

const businessHoursSchema = z.object({
  operatingDays: z.array(z.string()).default([]),
  deliveryIntervals: z.array(z.string().max(100)).default([]),
  schedules: z
    .record(
      z.string(),
      z.object({
        open: z.string().regex(/^\d{2}:\d{2}$/),
        close: z.string().regex(/^\d{2}:\d{2}$/),
      })
    )
    .optional(),
  deliveryMethods: z.array(z.enum(["PICKUP", "DELIVERY"])).min(1).optional(),
  pickupAddress: z.string().max(300).optional(),
});

const updateProfileSchema = z.object({
  storeName: z.string().min(2, "O nome da loja deve ter pelo menos 2 caracteres."),
  slug: z.string().min(2, "O slug deve ter pelo menos 2 caracteres.")
    .regex(/^[a-z0-9-]+$/, "O slug deve conter apenas letras minúsculas, números e hifens.")
    .refine((val) => !RESERVED_SLUGS.includes(val as any), {
      message: "Este link é reservado pelo sistema. Escolha outro.",
    }),
  pixKey: z.string().max(140, "Chave Pix inválida.").optional(),
  userName: z.string().min(2, "O seu nome deve ter pelo menos 2 caracteres."),
  businessHours: z.string().optional(),
  manualIsOpen: z.enum(["auto", "open", "closed"]).optional(),
});

export async function updateLojistaProfile(formData: FormData) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session || session.user.role !== "LOJISTA") {
      return { error: "Não autorizado." };
    }

    const data = {
      storeName: formData.get("storeName") as string,
      slug: formData.get("slug") as string,
      pixKey: formData.get("pixKey") as string,
      userName: formData.get("userName") as string,
      businessHours: formData.get("businessHours") as string,
      manualIsOpen: formData.get("manualIsOpen") as string,
    };

    const parsed = updateProfileSchema.safeParse(data);

    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message || "Dados inválidos." };
    }

    const { storeName, slug, pixKey, userName, businessHours, manualIsOpen } = parsed.data;

    let parsedBusinessHours = null;
    if (businessHours) {
      try {
        const rawJson = JSON.parse(businessHours);
        const validatedHours = businessHoursSchema.safeParse(rawJson);
        if (!validatedHours.success) {
          return { error: "Configuração de horários ou modalidades inválida." };
        }
        parsedBusinessHours = validatedHours.data;
      } catch (e) {
        return { error: "Formato de horário de funcionamento inválido." };
      }
    }

    const store = await db.query.stores.findFirst({
      where: eq(stores.userId, session.user.id),
    });

    if (!store) {
      return { error: "Loja não encontrada." };
    }

    // Verificar se o slug já está em uso por outra loja
    if (slug !== store.slug) {
      const existingStore = await db.query.stores.findFirst({
        where: eq(stores.slug, slug),
      });

      if (existingStore) {
        return { error: "Este slug (link) já está em uso. Escolha outro." };
      }
    }

    let finalManualIsOpen: boolean | null | undefined = undefined;
    if (manualIsOpen === "open") finalManualIsOpen = true;
    else if (manualIsOpen === "closed") finalManualIsOpen = false;
    else if (manualIsOpen === "auto") finalManualIsOpen = null;

    // Atualizar Loja
    const updateStoreFields: any = {
      name: storeName,
      slug: slug,
      pixKey: pixKey || null,
      businessHours: parsedBusinessHours,
      updatedAt: new Date(),
    };

    if (finalManualIsOpen !== undefined) {
      updateStoreFields.manualIsOpen = finalManualIsOpen;
    }

    await db.update(stores)
      .set(updateStoreFields)
      .where(eq(stores.id, store.id));

    // Garante que a subconta exista na OpenPix/Woovi para receber splits automaticamente
    if (pixKey && pixKey.trim() !== "") {
      try {
        await createOpenPixSubaccount(storeName, pixKey.trim());
      } catch (subErr) {
        console.error("[Minha Loja] Erro ao registrar subconta na OpenPix:", subErr);
      }
    }

    // Atualizar Usuário
    if (userName !== session.user.name) {
      await db.update(user)
        .set({
          name: userName,
          updatedAt: new Date(),
        })
        .where(eq(user.id, session.user.id));
    }

    revalidatePath("/lojista/minha-loja");
    revalidatePath("/lojista/dashboard");
    revalidatePath(`/${slug}`);
    if (store.slug && store.slug !== slug) {
      revalidatePath(`/${store.slug}`);
    }

    return { success: true };
  } catch (error) {
    console.error("Erro ao atualizar perfil:", error);
    return { error: "Erro interno ao atualizar perfil." };
  }
}
