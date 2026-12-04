import "dotenv/config";
import { hash } from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters before seeding.");
  }

  const passwordHash = await hash(password, 12);
  const admin = await db.user.upsert({
    where: { email },
    update: { name: "Administración", passwordHash, role: "ADMIN", disabled: false },
    create: { email, name: "Administración", passwordHash, role: "ADMIN" },
  });
  console.log(`Administrator ready: ${admin.email}`);

  if (process.env.SEED_DEMO_DATA !== "true") return;
  const demos = [
    {
      sku: "DEMO-AM-001",
      name: "Brisa de cítricos",
      brand: "Marca de muestra",
      fragrance: "Cítrica",
      presentation: "Eau de parfum · 50 ml",
      volumeMl: 50,
      description: "Artículo sintético de demostración. Sustituye por una ficha verificada.",
      priceCents: 89900,
      costCents: 51000,
      stockOnHand: 5,
      containsAlcohol: true,
    },
    {
      sku: "DEMO-AM-002",
      name: "Jardín al amanecer",
      brand: "Marca de muestra",
      fragrance: "Floral",
      presentation: "Perfume sin alcohol · 30 ml",
      volumeMl: 30,
      description: "Artículo sintético de demostración. Sustituye por una ficha verificada.",
      priceCents: 54900,
      costCents: 27000,
      stockOnHand: 3,
      containsAlcohol: false,
    },
    {
      sku: "DEMO-AM-003",
      name: "Madera quieta",
      brand: "Marca de muestra",
      fragrance: "Amaderada",
      presentation: "Eau de parfum · 100 ml",
      volumeMl: 100,
      description: "Artículo sintético de demostración. Sustituye por una ficha verificada.",
      priceCents: 129900,
      costCents: 78000,
      stockOnHand: 0,
      containsAlcohol: true,
    },
  ];

  for (const product of demos) {
    await db.product.upsert({
      where: { sku: product.sku },
      update: {},
      create: {
        ...product,
        lowStockAt: 2,
        packageWeightGrams: 320,
        packageLengthCm: 16,
        packageWidthCm: 12,
        packageHeightCm: 10,
      },
    });
  }
  console.log("Synthetic demo catalog ready. Replace it before accepting real sales.");
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => db.$disconnect());
