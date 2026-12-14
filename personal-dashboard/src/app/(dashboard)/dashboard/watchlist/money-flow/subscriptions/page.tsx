import { redirect } from "next/navigation";
import { MONEY_PATH } from "@/features/money-flow/routes";

export default async function Page({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
    else if (value) for (const item of value) params.append(key, item);
  }
  params.set("purpose", "subscription");
  redirect(MONEY_PATH + "/recurring?" + params.toString());
}
