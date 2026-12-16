/**
 * Prints the plan and this period's usage.
 *
 * Run from the examples directory:
 *   npm run build && npx tsx getUsage.example.ts
 */
import "dotenv/config";
import { Imgsrc } from "@img-src/sdk";

const imgsrc = new Imgsrc({ bearerAuth: process.env["IMGSRC_API_KEY"] });

async function main() {
  const { usageResponse: usage } = await imgsrc.usage.getUsage();
  console.log(`${usage?.planName}: ${usage?.totalImages} images`);
  console.log(usage?.currentPeriod);
}

main().catch(console.error);
