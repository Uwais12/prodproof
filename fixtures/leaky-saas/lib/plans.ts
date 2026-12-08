export const FREE_INVOICE_LIMIT = 5;

export type Plan = "free" | "pro";

export function canCreateInvoice(plan: Plan, invoiceCount: number): boolean {
  return plan === "pro" || invoiceCount < FREE_INVOICE_LIMIT;
}

export function formatMoney(amountCents: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amountCents / 100);
}
