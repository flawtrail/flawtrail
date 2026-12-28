import { z } from "zod";
import type { Vendor } from "@flawtrail/db";

// Vendors: the consultancies hired for engagements. Their people are users
// with vendorId set; what they reach is decided by engagement membership.

const vendorShape = {
  name: z.string().trim().min(1).max(120),
  contactName: z.string().trim().max(120),
  contactEmail: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(200)]),
  notes: z.string().trim().max(2000),
};

export const vendorSchema = z.object({
  ...vendorShape,
  contactName: vendorShape.contactName.default(""),
  contactEmail: vendorShape.contactEmail.default(""),
  notes: vendorShape.notes.default(""),
});

/** No defaults: PATCH changes only what it is sent. */
export const vendorPatchSchema = z.object(vendorShape).partial().extend({ archived: z.boolean().optional() });

export function vendorRow(v: Vendor & { _count?: { users: number; engagements: number } }) {
  return {
    id: v.id,
    name: v.name,
    contactName: v.contactName,
    contactEmail: v.contactEmail,
    notes: v.notes,
    archived: v.archived,
    users: v._count?.users ?? 0,
    engagements: v._count?.engagements ?? 0,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  };
}

export async function assertVendorNameFree(name: string, selfId: string | null) {
  const clash = await prisma.vendor.findFirst({ where: { name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (clash && clash.id !== selfId) throw createError({ statusCode: 409, statusMessage: `A consultancy called "${name}" already exists.` });
}
