"use client";

import { useState } from "react";

export function UpgradeButton() {
  const [loading, setLoading] = useState(false);

  async function upgrade() {
    setLoading(true);
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        priceId: process.env.NEXT_PUBLIC_STRIPE_PRICE_ID,
        amount: 900,
      }),
    });
    const { url } = await res.json();
    window.location.href = url;
  }

  return (
    <button onClick={upgrade} disabled={loading}>
      {loading ? "Redirecting…" : "Upgrade to Pro, £9/month"}
    </button>
  );
}
