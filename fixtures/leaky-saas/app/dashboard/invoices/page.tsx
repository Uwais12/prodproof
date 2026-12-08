import Link from "next/link";
import { addClient } from "@/app/actions/clients";
import { createInvoice } from "@/app/actions/invoices";
import { formatMoney } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";

export default async function InvoicesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: invoices } = await supabase
    .from("invoices")
    .select("id, number, amount_cents, currency, status, due_date")
    .eq("user_id", user!.id)
    .order("created_at", { ascending: false });

  const { data: clients } = await supabase
    .from("clients")
    .select("id, name")
    .eq("user_id", user!.id)
    .order("name");

  return (
    <>
      <h1>Invoices</h1>
      <table>
        <thead>
          <tr>
            <th>Number</th>
            <th>Amount</th>
            <th>Status</th>
            <th>Due</th>
          </tr>
        </thead>
        <tbody>
          {invoices?.map((invoice) => (
            <tr key={invoice.id}>
              <td>
                <Link href={`/dashboard/invoices/${invoice.id}`}>{invoice.number}</Link>
              </td>
              <td>{formatMoney(invoice.amount_cents, invoice.currency)}</td>
              <td>{invoice.status}</td>
              <td>{invoice.due_date}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>New invoice</h2>
      <form action={createInvoice}>
        <select name="clientId" required>
          {clients?.map((client) => (
            <option key={client.id} value={client.id}>
              {client.name}
            </option>
          ))}
        </select>
        <input name="number" placeholder="INV-0001" required />
        <input name="amount" type="number" step="0.01" min="0.01" placeholder="Amount" required />
        <input name="dueDate" type="date" required />
        <textarea name="notes" placeholder="Notes" />
        <button type="submit">Create invoice</button>
      </form>

      <h2>New client</h2>
      <form action={addClient}>
        <input name="name" placeholder="Client name" required />
        <input name="email" type="email" placeholder="billing@client.com" required />
        <button type="submit">Add client</button>
      </form>
    </>
  );
}
