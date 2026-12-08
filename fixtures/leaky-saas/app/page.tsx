import Link from "next/link";

export default function LandingPage() {
  return (
    <main>
      <h1>Invoices that get you paid.</h1>
      <p>
        Tallybook is the simplest way for freelancers to send invoices, chase
        late payers and see what they have earned this month.
      </p>
      <ul>
        <li>Send a professional invoice in under a minute</li>
        <li>Automatic reminders when a client is late</li>
        <li>Export everything for your accountant</li>
      </ul>
      <p>Free for your first 5 invoices. Pro is £9 a month.</p>
      <Link href="/login">Get started</Link>
    </main>
  );
}
