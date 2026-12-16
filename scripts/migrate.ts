/**
 * Göçleri tablo sahibi rolle (DATABASE_OWNER_URL) uygular.
 * Kullanım: npm run db:migrate
 */
import "dotenv/config";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL tanımlı değil");
  const client = postgres(url, { max: 1, onnotice: () => {} });
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
  console.log("Göçler uygulandı.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
