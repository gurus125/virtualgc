/**
 * Creates or updates the single host account from HOST_EMAIL / HOST_PASSWORD,
 * and makes sure the SlotState/Settings rows exist. Safe to run repeatedly.
 */
import "../server/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../server/auth/password";
import { newObsToken } from "../server/routes/host";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.HOST_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.HOST_PASSWORD ?? "";
  if (!email || !password) throw new Error("Set HOST_EMAIL and HOST_PASSWORD");
  if (process.env.NODE_ENV === "production" && password.length < 10) throw new Error("HOST_PASSWORD must be at least 10 characters");
  await prisma.slotState.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  await prisma.settings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  const passwordHash = await hashPassword(password);
  const existing = await prisma.host.findFirst();
  if (existing) {
    await prisma.host.update({ where: { id: existing.id }, data: { email, passwordHash } });
    console.log(`Updated host account ${email}`);
  } else {
    await prisma.host.create({ data: { email, passwordHash, obsToken: newObsToken() } });
    console.log(`Created host account ${email}`);
  }
}

main().finally(() => prisma.$disconnect());
