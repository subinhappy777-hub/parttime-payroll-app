-- T08 프로젝트 SQL Editor에서 검토 후 한 번 실행합니다.
-- T08의 기존 테이블과 데이터는 변경하지 않습니다.
create table if not exists public.payroll_app_state (
  store_id text primary key,
  state jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.payroll_app_state enable row level security;
revoke all on table public.payroll_app_state from public, anon, authenticated;
grant select, insert, update on table public.payroll_app_state to service_role;
