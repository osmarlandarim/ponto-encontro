-- 016 · Versões do app fora da loja
--
-- Na fase de testes o APK é instalado à mão. Cada build nova ganha uma linha
-- aqui (feita por quem publica, com a service_role); ao abrir, o app compara
-- o próprio versionCode com o maior da tabela e oferece o download.
-- Mudanças só de código chegam sozinhas pelo EAS Update e não passam por aqui.
--   required = true: a versão instalada deixou de funcionar com o servidor
--   (a pessoa só tem a opção de atualizar).

create table public.app_releases (
  id            bigint generated always as identity primary key,
  platform      text not null check (platform in ('android','ios')),
  version_code  int  not null check (version_code > 0),
  version_name  text not null,
  url           text not null check (url ~ '^https://'),
  notes         text check (char_length(notes) <= 500),
  required      boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (platform, version_code)
);

alter table public.app_releases enable row level security;

-- Pública (o app pode checar antes do login)
create policy app_releases_select on public.app_releases
  for select to anon, authenticated using (true);

revoke all on public.app_releases from anon, authenticated;
grant select on public.app_releases to anon, authenticated;
grant all on public.app_releases to service_role;

-- A mais nova de cada plataforma; obrigatória se alguma acima da instalada for.
create function public.latest_app_release(p_platform text, p_installed int)
returns table (version_code int, version_name text, url text, notes text, required boolean)
language sql stable security definer set search_path = public as $$
  select r.version_code, r.version_name, r.url, r.notes,
         exists (select 1 from app_releases x
                  where x.platform = p_platform and x.version_code > p_installed and x.required)
    from app_releases r
   where r.platform = p_platform and r.version_code > p_installed
   order by r.version_code desc
   limit 1;
$$;

revoke all on function public.latest_app_release(text, int) from public;
grant execute on function public.latest_app_release(text, int) to anon, authenticated;
