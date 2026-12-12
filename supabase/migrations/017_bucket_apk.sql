-- 017 · Onde ficam os APKs gerados neste computador (scripts/apk-local.ps1)
--
-- Bucket público para leitura (o link vai em app_releases.url e no WhatsApp).
-- Sem policies de escrita: só a service_role (o script) envia arquivos.
-- 50 MB é o limite por arquivo do plano gratuito; o APK sai só para arm64.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('apk', 'apk', true, 52428800, array['application/vnd.android.package-archive', 'application/octet-stream'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
