-- MINI POS Project Pulse / Command Center
-- Run this entire file in Supabase Dashboard -> SQL Editor.
-- This database stores PROJECT TRACKING DATA only. It does not replace mini_pos MySQL/MariaDB.

begin;

create schema if not exists private;

create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  role_label text not null check (char_length(trim(role_label)) between 1 and 130),
  module_key text not null check (module_key in ('core','products','inventory','history','reports')),
  bio text not null default '' check (char_length(bio) <= 300),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.project_members(id) on delete restrict,
  track text not null check (track in ('cli','gui')),
  module_key text not null check (module_key in ('core','auth','products','inventory','transactions','history','reports','dashboard','integration')),
  title text not null check (char_length(trim(title)) between 1 and 140),
  description text not null default '' check (char_length(description) <= 700),
  acceptance_criteria text not null default '' check (char_length(acceptance_criteria) <= 1000),
  status text not null default 'todo' check (status in ('todo','in_progress','review','done')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_date date,
  evidence_url text check (evidence_url is null or evidence_url ~ '^https?://'),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.project_settings (
  id smallint primary key default 1 check (id = 1),
  project_name text not null default 'MINI POS' check (char_length(project_name) between 1 and 100),
  project_subtitle text not null default 'Point of Sale Management System' check (char_length(project_subtitle) <= 150),
  project_description text not null default 'Satu backend Bash, dua antarmuka, satu database MySQL/MariaDB.' check (char_length(project_description) <= 400),
  project_status text not null default 'In Development' check (project_status in ('In Development','Testing & Integration','Completed','On Hold')),
  target_date date,
  updated_at timestamptz not null default now()
);

create table if not exists public.project_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  title text not null,
  summary text not null,
  task_id uuid references public.project_tasks(id) on delete set null,
  member_name text,
  track text check (track is null or track in ('cli','gui')),
  created_at timestamptz not null default now()
);

create index if not exists project_tasks_member_track_idx on public.project_tasks(member_id, track);
create index if not exists project_tasks_status_idx on public.project_tasks(status);
create index if not exists project_tasks_sort_idx on public.project_tasks(sort_order, created_at);
create index if not exists activity_logs_created_idx on public.activity_logs(created_at desc);

-- This function is used by RLS policies. It reads the admin allow-list using its owner privileges.
create or replace function private.is_project_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_admins pa
    where pa.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_project_admin() from public;
grant usage on schema private to authenticated;
grant execute on function private.is_project_admin() to authenticated;

create or replace function public.set_project_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.log_project_task_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_name text;
  v_title text;
  v_summary text;
begin
  if tg_op = 'INSERT' then
    select display_name into v_member_name from public.project_members where id = new.member_id;
    insert into public.activity_logs(event_type, title, summary, task_id, member_name, track)
    values ('task_created', 'Task created', new.title || ' · ' || upper(new.track) || ' · ' || coalesce(v_member_name, 'Unassigned'), new.id, coalesce(v_member_name, 'Unassigned'), new.track);
    return new;
  elsif tg_op = 'UPDATE' then
    select display_name into v_member_name from public.project_members where id = new.member_id;
    if old.status is distinct from new.status then
      v_title := 'Task status changed';
      v_summary := new.title || ': ' || replace(old.status, '_', ' ') || ' → ' || replace(new.status, '_', ' ') || ' · ' || coalesce(v_member_name, 'Unassigned');
      v_title := case new.status when 'done' then 'Task completed' when 'review' then 'Task sent to review' when 'in_progress' then 'Task started' else v_title end;
    else
      v_title := 'Task updated';
      v_summary := new.title || ' · ' || upper(new.track) || ' · ' || coalesce(v_member_name, 'Unassigned');
    end if;
    insert into public.activity_logs(event_type, title, summary, task_id, member_name, track)
    values ('task_updated', v_title, v_summary, new.id, coalesce(v_member_name, 'Unassigned'), new.track);
    return new;
  elsif tg_op = 'DELETE' then
    select display_name into v_member_name from public.project_members where id = old.member_id;
    insert into public.activity_logs(event_type, title, summary, task_id, member_name, track)
    values ('task_deleted', 'Task removed', old.title || ' · ' || upper(old.track) || ' · ' || coalesce(v_member_name, 'Unassigned'), null, coalesce(v_member_name, 'Unassigned'), old.track);
    return old;
  end if;
  return null;
end;
$$;

create or replace function public.set_project_settings_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists project_members_updated_at on public.project_members;
create trigger project_members_updated_at before update on public.project_members
for each row execute function public.set_project_updated_at();

drop trigger if exists project_tasks_updated_at on public.project_tasks;
create trigger project_tasks_updated_at before update on public.project_tasks
for each row execute function public.set_project_updated_at();

drop trigger if exists project_tasks_activity on public.project_tasks;
create trigger project_tasks_activity after insert or update or delete on public.project_tasks
for each row execute function public.log_project_task_activity();

drop trigger if exists project_settings_updated_at on public.project_settings;
create trigger project_settings_updated_at before update on public.project_settings
for each row execute function public.set_project_settings_updated_at();

-- Enable RLS on every table exposed through the Data API.
alter table public.project_members enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_settings enable row level security;
alter table public.project_admins enable row level security;
alter table public.activity_logs enable row level security;

-- Remove the policies created by an earlier run of this script, then apply the full policy set.
drop policy if exists project_members_public_read on public.project_members;
drop policy if exists project_members_admin_manage on public.project_members;
drop policy if exists project_tasks_public_read on public.project_tasks;
drop policy if exists project_tasks_admin_manage on public.project_tasks;
drop policy if exists project_settings_public_read on public.project_settings;
drop policy if exists project_settings_admin_update on public.project_settings;
drop policy if exists project_admins_self_read on public.project_admins;
drop policy if exists activity_logs_public_read on public.activity_logs;

create policy project_members_public_read
on public.project_members for select to anon, authenticated
using (is_active = true);

create policy project_members_admin_manage
on public.project_members for all to authenticated
using ((select private.is_project_admin()))
with check ((select private.is_project_admin()));

create policy project_tasks_public_read
on public.project_tasks for select to anon, authenticated
using (exists (
  select 1 from public.project_members pm
  where pm.id = project_tasks.member_id and pm.is_active = true
));

create policy project_tasks_admin_manage
on public.project_tasks for all to authenticated
using ((select private.is_project_admin()))
with check ((select private.is_project_admin()));

create policy project_settings_public_read
on public.project_settings for select to anon, authenticated
using (true);

create policy project_settings_admin_update
on public.project_settings for update to authenticated
using ((select private.is_project_admin()))
with check ((select private.is_project_admin()));

-- An authenticated user can verify only their own allow-list row. This is used after password login.
create policy project_admins_self_read
on public.project_admins for select to authenticated
using (user_id = (select auth.uid()));

create policy activity_logs_public_read
on public.activity_logs for select to anon, authenticated
using (true);

-- Least-privilege SQL grants. Policies above decide which authenticated user may mutate rows.
grant usage on schema public to anon, authenticated;
grant select on public.project_members, public.project_tasks, public.project_settings, public.activity_logs to anon, authenticated;
grant insert, update, delete on public.project_members, public.project_tasks to authenticated;
grant update on public.project_settings to authenticated;
grant select on public.project_admins to authenticated;

-- Keep public-facing logs append-only. The trigger inserts rows with its security-definer owner rights.
revoke insert, update, delete on public.activity_logs from anon, authenticated;
revoke insert, update, delete on public.project_admins from anon, authenticated;

-- Ensure Postgres Changes is enabled for the tables watched by both portals.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_members') then
    alter publication supabase_realtime add table public.project_members;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_tasks') then
    alter publication supabase_realtime add table public.project_tasks;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_settings') then
    alter publication supabase_realtime add table public.project_settings;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_logs') then
    alter publication supabase_realtime add table public.activity_logs;
  end if;
end;
$$;

commit;

-- -----------------------------------------------------------------------------
-- INITIAL SEED: Based on MASTER_CONTEXT_AND_RULES.md + both uploaded PDF guides.
-- 'review' means baseline implementation exists but still needs review/integration.
-- No task is seeded as 'done' because the documents require full DoD + runtime tests.
-- Re-running this block does NOT overwrite statuses changed by Admin (ON CONFLICT DO NOTHING).
-- -----------------------------------------------------------------------------

begin;

-- Keep the initial Activity page clean; the trigger is restored after seed data is inserted.
drop trigger if exists project_tasks_activity on public.project_tasks;

insert into public.project_members(id, display_name, role_label, module_key, bio, sort_order, is_active) values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'Haliq', 'Koordinator · Core, Auth, Transactions & Integrasi', 'core', 'Pemilik fondasi sistem, autentikasi Admin, transaksi tunai, dashboard, shared UI, API router, dan integrasi Apache CGI.', 1, true),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'Bahram', 'Products · Manajemen Barang', 'products', 'Pemilik master barang: create, list, search, update, soft delete, CLI Products, API dan Web Products.', 2, true),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'Rafis', 'Inventory · Pengelolaan Stok', 'inventory', 'Pemilik stok masuk, stok keluar manual, penyesuaian stok, stock_movements, CLI dan Web Inventory.', 3, true),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'Hasan', 'History · Riwayat Transaksi', 'history', 'Pemilik daftar transaksi, pencarian invoice/tanggal, detail transaksi berbasis snapshot, CLI dan Web History.', 4, true),
  ('a0000000-0000-4000-8000-000000000005'::uuid, 'Haikal', 'Reports · Laporan Penjualan', 'reports', 'Pemilik report_daily, rekap omzet, jumlah transaksi, unit terjual, CLI dan Web Reports.', 5, true)
on conflict (id) do nothing;

insert into public.project_settings(id, project_name, project_subtitle, project_description, project_status)
values (1, 'MINI POS', 'Point of Sale Management System', 'Satu backend Bash, dua antarmuka, satu database MySQL/MariaDB.', 'In Development')
on conflict (id) do nothing;

insert into public.project_tasks(id, member_id, track, module_key, title, description, acceptance_criteria, status, priority, sort_order) values
  ('c0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'cli', 'core', 'Core, bootstrap & database helper', 'Baseline core tersedia: lib/bootstrap.sh dan lib/core/*.sh memuat konfigurasi, validasi, response, db_query, db_escape, db_transaction, dan db_ping.', 'Semua helper dapat dimuat; konfigurasi lokal tidak masuk Git; db_ping serta bootstrap smoke test lulus.', 'review', 'high', 10),
  ('c0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'cli', 'auth', 'Setup satu Admin & autentikasi CLI', 'bin/setup.sh membuat Admin pertama; cli/login.sh memverifikasi hash password dan menetapkan CLI_USER_ID / CLI_USERNAME.', 'Hanya satu Admin dibuat; password tidak tampil saat input; login benar/salah diuji.', 'review', 'high', 20),
  ('c0000000-0000-4000-8000-000000000003'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'cli', 'transactions', 'Business logic transaksi tunai atomik', 'transaction_calculate_total, transaction_create, dan transaction_get_detail menghitung dari harga database serta memproses transaksi dalam db_transaction.', 'Stok cukup, pembayaran cukup, snapshot detail, pengurangan stok dan movement SALE konsisten; kegagalan me-rollback seluruh perubahan.', 'review', 'urgent', 30),
  ('c0000000-0000-4000-8000-000000000004'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'cli', 'transactions', 'CLI checkout & keranjang penjualan', 'cli/modules/transactions.sh menerima item product_id:quantity, menghitung total, menerima pembayaran, dan menampilkan invoice/kembalian.', 'CLI memanggil business logic bersama; produk nonaktif/stok kurang/pembayaran kurang ditolak dengan pesan jelas.', 'review', 'high', 40),
  ('c0000000-0000-4000-8000-000000000005'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'cli', 'dashboard', 'Dashboard summary backend', 'dashboard_summary membaca active_products, transactions_today, sales_today, low_stock_products, generated_at.', 'Query read-only; hasil JSON valid; diuji pada database kosong dan berisi data.', 'review', 'normal', 50),
  ('c0000000-0000-4000-8000-000000000006'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'cli', 'integration', 'Integrasi menu CLI seluruh modul', 'cli/menu.sh pada snapshot baru memuat Products dan Transactions; menu Inventory, History, dan Reports masih perlu diaktifkan setelah modul anggota siap.', 'Semua menu memanggil fungsi CLI pemilik modul; menu tidak berisi SQL/business logic duplikat.', 'todo', 'high', 60),
  ('c0000000-0000-4000-8000-000000000007'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'cli', 'products', 'Business logic Products CRUD', 'product_create, product_list, product_find, product_update, product_delete tersedia pada baseline Bash.', 'Create selalu stock=0; update tidak mengubah stock/is_active; delete hanya soft delete; return code sesuai kontrak.', 'review', 'high', 70),
  ('c0000000-0000-4000-8000-000000000008'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'cli', 'products', 'CLI Manajemen Barang', 'cli/modules/products.sh menyediakan tambah, daftar, cari, ubah, nonaktifkan, filter aktif/nonaktif dan stok menipis.', 'Menu memakai fungsi Products; input invalid dan duplikasi ditangani; tidak ada SQL di CLI.', 'review', 'high', 80),
  ('c0000000-0000-4000-8000-000000000009'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'cli', 'products', 'Pengujian Products & edge cases', 'Lengkapi uji create, duplicate product_code, validasi nama/harga/min_stock, filter, update tanpa ubah stok, dan soft delete.', 'bash tests/manual_products_crud.sh dan tests/modules/products.sh lulus pada database uji; output JSON valid.', 'todo', 'normal', 90),
  ('c0000000-0000-4000-8000-000000000010'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'cli', 'inventory', 'Business logic Inventory', 'Implement inventory_add, inventory_issue, inventory_adjust, dan inventory_list menggunakan db helper bersama.', 'IN, OUT, ADJUSTMENT memperbarui products.stock; stok tidak negatif; semua input tervalidasi.', 'todo', 'urgent', 100),
  ('c0000000-0000-4000-8000-000000000011'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'cli', 'inventory', 'Audit pergerakan stok atomik', 'Setiap perubahan stok mencatat stock_movements berisi movement_type, quantity absolut, stock_before, stock_after, notes.', 'Update stok dan insert movement berada dalam satu transaksi; keduanya berhasil atau rollback bersama.', 'todo', 'high', 110),
  ('c0000000-0000-4000-8000-000000000012'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'cli', 'inventory', 'CLI Pengelolaan Stok', 'Buat menu terminal untuk stok masuk, stok keluar manual, penyesuaian, daftar stok dan indikator stok minimum.', 'CLI hanya mengumpulkan input/menampilkan hasil; fungsi bisnis Inventory tetap menjadi sumber kebenaran.', 'todo', 'normal', 120),
  ('c0000000-0000-4000-8000-000000000013'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'cli', 'history', 'Business logic History read-only', 'Implement history_list [date_from] [date_to] [invoice_search] dan history_detail <transaction_id>.', 'Membaca transactions dan transaction_details; memakai snapshot item; tidak ada INSERT/UPDATE/DELETE.', 'todo', 'high', 130),
  ('c0000000-0000-4000-8000-000000000014'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'cli', 'history', 'Filter invoice, tanggal & detail snapshot', 'Tambahkan pencarian invoice, filter tanggal YYYY-MM-DD, daftar transaksi terbaru dan detail item.', 'Tanggal tervalidasi; detail historis memakai snapshot kode/nama/harga, bukan harga produk saat ini.', 'todo', 'normal', 140),
  ('c0000000-0000-4000-8000-000000000015'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'cli', 'history', 'CLI Riwayat Transaksi', 'Buat tampilan terminal daftar transaksi, pencarian invoice/periode dan detail transaksi.', 'CLI read-only dan memanggil history_list/history_detail; data kosong dan ID tak ditemukan ditangani.', 'todo', 'normal', 150),
  ('c0000000-0000-4000-8000-000000000016'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'cli', 'reports', 'Business logic laporan harian', 'Implement report_daily [YYYY-MM-DD] dari transactions dan transaction_details tanpa tabel laporan baru.', 'Omzet=SUM(transactions.total), transaction_count=COUNT(id), items_sold=SUM(quantity); hasil nol bila tidak ada data.', 'todo', 'high', 160),
  ('c0000000-0000-4000-8000-000000000017'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'cli', 'reports', 'CLI Laporan Penjualan', 'Buat tampilan terminal tanggal laporan, omzet, jumlah transaksi dan jumlah unit terjual.', 'CLI menggunakan report_daily; nominal tetap integer Rupiah dan diformat hanya untuk tampilan.', 'todo', 'normal', 170),
  ('c0000000-0000-4000-8000-000000000018'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'cli', 'reports', 'Pengujian agregasi & tanggal laporan', 'Uji database kosong, transaksi satu/banyak item, beberapa transaksi, tanggal berbeda, tanggal invalid.', 'Omzet tidak terduplikasi oleh JOIN detail; query read-only dan output JSON konsisten.', 'todo', 'normal', 180),
  ('c0000000-0000-4000-8000-000000000019'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'gui', 'integration', 'Shared UI & API client Web', 'Baseline web/assets/js/api.js, app.js, CSS bersama, login.html, dan dashboard.html sudah tersedia.', 'Satu API client; request same-origin ke /cgi-bin/api.cgi; error/401 dan CSRF ditangani konsisten.', 'review', 'high', 190),
  ('c0000000-0000-4000-8000-000000000020'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'gui', 'auth', 'Web login, session & CSRF', 'Route auth.login/auth.me/auth.logout mengelola session server-side, cookie MINIPOS_SESSION, TTL dan CSRF.', 'Protected action memeriksa session; POST mutasi memerlukan CSRF; logout menghapus session.', 'review', 'urgent', 200),
  ('c0000000-0000-4000-8000-000000000021'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'gui', 'dashboard', 'Dashboard Web summary', 'dashboard.html dan dashboard.js menampilkan dashboard.summary dari backend Bash.', 'Metrik active products, transaksi hari ini, sales hari ini, low stock dan generated_at berasal dari API.', 'review', 'normal', 210),
  ('c0000000-0000-4000-8000-000000000022'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'gui', 'transactions', 'Web form transaksi', 'transactions.html dan transactions.js menyediakan cart, jumlah, pembayaran, request transactions.create, invoice/total/kembalian.', 'Browser tidak menghitung total bisnis/percaya harga dari input; server Bash menghitung dan memvalidasi.', 'review', 'high', 220),
  ('c0000000-0000-4000-8000-000000000023'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'gui', 'integration', 'Integrasi dispatcher API router', 'Baseline router baru dispatch auth.login, auth.me, auth.logout, dashboard.summary, transactions.create. Action modul lain harus ditambahkan oleh Haliq setelah kontrak route diterima.', 'Setiap route anggota didaftarkan eksplisit; method, session, CSRF, response envelope dan status HTTP teruji.', 'in_progress', 'urgent', 230),
  ('c0000000-0000-4000-8000-000000000024'::uuid, 'a0000000-0000-4000-8000-000000000001'::uuid, 'gui', 'integration', 'Deployment & runtime Apache CGI', 'Final Web MINI POS berjalan pada Apache Linux/Ubuntu dengan DocumentRoot web/, ScriptAlias cgi-bin/, database config dan storage session.', 'auth.me tanpa cookie memberi 401 normal; login dan endpoint teruji; error/access log diperiksa.', 'todo', 'high', 240),
  ('c0000000-0000-4000-8000-000000000025'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'gui', 'products', 'Products API route & router handoff', 'Implement products.list/find/create/update/delete di lib/api/routes/products.sh; siapkan kontrak untuk dispatcher Haliq.', 'GET read-only; POST session+CSRF; create stock=0; update tidak menerima stok; delete soft delete.', 'todo', 'high', 250),
  ('c0000000-0000-4000-8000-000000000026'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'gui', 'products', 'Halaman Web Manajemen Barang', 'Bangun web/pages/products.html dan products.js: tabel, search, filter, add/edit form, konfirmasi nonaktifkan.', 'Memakai window.MINIPOS_API.apiRequest; render teks DB dengan textContent/escaping; tanpa SQL bisnis di JS.', 'todo', 'high', 260),
  ('c0000000-0000-4000-8000-000000000027'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid, 'gui', 'products', 'UX responsive & pengujian Products Web', 'Lengkapi loading/empty/error/success, format Rupiah, stok dan status aktif/nonaktif.', 'Selector HTML/JS cocok; node --check; route contract dan handoff uji Apache CGI disediakan.', 'todo', 'normal', 270),
  ('c0000000-0000-4000-8000-000000000028'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'gui', 'inventory', 'Inventory API route & router handoff', 'Implement inventory.list/add/issue/adjust pada lib/api/routes/inventory.sh dan koordinasikan dispatcher Haliq.', 'GET untuk daftar; POST untuk mutasi; session+CSRF; payload dan JSON response konsisten.', 'todo', 'high', 280),
  ('c0000000-0000-4000-8000-000000000029'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'gui', 'inventory', 'Halaman Web Pengelolaan Stok', 'Bangun inventory.html dan inventory.js untuk stok masuk, keluar manual, penyesuaian, daftar stok dan stok minimum.', 'Menggunakan shared api.js; tidak mengubah master harga/nama barang; tidak membuat movement SALE.', 'todo', 'high', 290),
  ('c0000000-0000-4000-8000-000000000030'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid, 'gui', 'inventory', 'UX responsive & integrasi Inventory Web', 'Lengkapi validasi tampilan, loading/empty/error, daftar pergerakan stok dan pengujian integrasi.', 'Perubahan stok terlihat konsisten di products.stock dan stock_movements setelah API diuji di Apache.', 'todo', 'normal', 300),
  ('c0000000-0000-4000-8000-000000000031'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'gui', 'history', 'History API read-only & router handoff', 'Implement GET history.list dan history.detail pada lib/api/routes/history.sh; koordinasikan dispatcher Haliq.', 'Session diwajibkan; tidak ada action edit/delete/insert transaksi; filter date dan invoice tervalidasi.', 'todo', 'high', 310),
  ('c0000000-0000-4000-8000-000000000032'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'gui', 'history', 'Halaman Web Riwayat Transaksi', 'Bangun history.html dan history.js untuk daftar, pencarian invoice/tanggal, serta panel/modal detail.', 'Memakai snapshot transaction_details; shared api.js; format tanggal dan Rupiah jelas.', 'todo', 'high', 320),
  ('c0000000-0000-4000-8000-000000000033'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid, 'gui', 'history', 'UX responsive & pengujian History Web', 'Lengkapi loading/empty/error, pagination/batas data, detail transaksi dan static test.', 'GET only; validasi selector/action/response; handoff runtime test Ubuntu Apache disiapkan.', 'todo', 'normal', 330),
  ('c0000000-0000-4000-8000-000000000034'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'gui', 'reports', 'Reports API read-only & router handoff', 'Implement GET reports.daily pada lib/api/routes/reports.sh dan serahkan kontrak action/date ke Haliq.', 'Session diwajibkan; fungsi report_daily menjadi sumber hitung; tidak mengubah data.', 'todo', 'high', 340),
  ('c0000000-0000-4000-8000-000000000035'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'gui', 'reports', 'Halaman Web Laporan Penjualan', 'Bangun reports.html dan reports.js untuk omzet, jumlah transaksi, unit terjual, dan tanggal laporan.', 'Data dari reports.daily; GUI hanya format angka/tanggal dan render; tidak membuat tabel reports.', 'todo', 'high', 350),
  ('c0000000-0000-4000-8000-000000000036'::uuid, 'a0000000-0000-4000-8000-000000000005'::uuid, 'gui', 'reports', 'UX responsive & pengujian Reports Web', 'Lengkapi date picker, loading/empty/error, validasi tanggal, dan uji tanggal tanpa data.', 'Omzet menggunakan SUM(transactions.total) dan tidak terduplikasi oleh JOIN detail; handoff CGI disiapkan.', 'todo', 'normal', 360)
on conflict (id) do nothing;

-- Log user-created/updated/deleted tasks after the initial seed.
create trigger project_tasks_activity after insert or update or delete on public.project_tasks
for each row execute function public.log_project_task_activity();

commit;
