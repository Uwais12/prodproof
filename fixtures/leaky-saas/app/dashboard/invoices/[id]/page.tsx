import { notFound } from "next/navigation";
import { getInvoice, updateInvoiceStatus } from "@/app/actions/invoices";
import { formatMoney } from "@/lib/plans";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const invoice = await getInvoice(id);

  if (!invoice) {
    notFound();
  }

  return (
    <>
      <h1>Invoice {invoice.number}</h1>
      <p>
        Billed to {invoice.clients?.name} ({invoice.clients?.email})
      </p>
      <p>{formatMoney(invoice.amount_cents, invoice.currency)}</p>
      <p>Due {invoice.due_date}</p>
      <p>Status: {invoice.status}</p>
      {invoice.notes && <p>{invoice.notes}</p>}

      <form action={updateInvoiceStatus}>
        <input type="hidden" name="id" value={invoice.id} />
        <select name="status" defaultValue={invoice.status}>
          <option value="draft">Draft</option>
          <option value="sent">Sent</option>
          <option value="paid">Paid</option>
        </select>
        <button type="submit">Update status</button>
      </form>
    </>
  );
}
