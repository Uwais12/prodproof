create table public.clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  email text not null,
  address text,
  vat_number text,
  created_at timestamptz not null default now()
);

create index clients_user_id_idx on public.clients (user_id);
