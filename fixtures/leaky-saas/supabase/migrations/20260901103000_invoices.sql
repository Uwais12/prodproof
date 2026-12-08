create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  number text not null,
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'gbp',
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'overdue')),
  due_date date not null,
  notes text,
  created_at timestamptz not null default now()
);

create index invoices_user_id_idx on public.invoices (user_id);

alter table public.invoices enable row level security;

create policy "Invoices can be viewed with a link"
  on public.invoices for select
  using (true);

create policy "Users can create their own invoices"
  on public.invoices for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own invoices"
  on public.invoices for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own invoices"
  on public.invoices for delete
  to authenticated
  using ((select auth.uid()) = user_id);
