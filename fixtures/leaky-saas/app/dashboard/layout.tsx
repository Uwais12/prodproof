import Link from "next/link";
import { signOut } from "@/app/actions/auth";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <nav>
        <Link href="/dashboard">Overview</Link>
        <Link href="/dashboard/invoices">Invoices</Link>
        <Link href="/dashboard/settings/billing">Billing</Link>
        <form action={signOut}>
          <button type="submit">Sign out</button>
        </form>
      </nav>
      <main>{children}</main>
    </>
  );
}
