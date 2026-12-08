# Tallybook

Invoices for freelancers. Create clients, send invoices, get paid.

## Stack

- Next.js 15 (App Router, server actions)
- Supabase (auth + Postgres)
- Stripe (Pro subscription, £9/month)
- Vercel (hosting + daily reminder cron)

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in your keys
npx supabase start
npx supabase db reset
npm run dev
```

## Plans

| Plan | Price | Limits |
|---|---|---|
| Free | £0 | 5 invoices |
| Pro | £9/mo | Unlimited invoices, CSV export, reminders |

## Stripe

Point a webhook at `/api/stripe/webhook` and subscribe to
`checkout.session.completed`, `customer.subscription.updated` and
`customer.subscription.deleted`.
