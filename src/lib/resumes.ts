import { prisma } from "./db";

/**
 * The resume that drives match scoring for a user: their explicitly chosen
 * active resume (`isDefault`) if set, otherwise their latest upload.
 */
export async function getActiveResume(userId: string) {
  const starred = await prisma.resume.findFirst({
    where: { userId, isDefault: true },
    orderBy: { createdAt: "desc" },
  });
  if (starred) return starred;
  return prisma.resume.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } });
}
