import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = "pritamrao38@gmail.com";
  const plainPassword = "Admin@123";
  const password = await bcrypt.hash(plainPassword, 10);

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, password },
  });

  console.log("\n========================================");
  console.log("  Seed complete — single user created");
  console.log("========================================");
  console.log(`  Email:    ${email}`);
  console.log(`  Password: ${plainPassword}`);
  console.log("  User ID:  " + user.id);
  console.log("----------------------------------------");
  console.log("  IMPORTANT: change these credentials after");
  console.log("  your first login (Settings > Account).");
  console.log("========================================\n");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
