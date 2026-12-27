-- Ghar Ki Awaaz schema (Supabase Postgres)
-- Tables use row-level security with NO policies: they are reachable only
-- through the SECURITY DEFINER functions below, which check each member's secret token.

create extension if not exists pgcrypto;

create table public.families (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null,
  relation text,
  language_code text not null,
  voice_gender text not null default 'female' check (voice_gender in ('female','male')),
  token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create index on public.members(family_id);

create table public.audio_blobs (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index on public.audio_blobs(family_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  sender_id uuid not null references public.members(id) on delete cascade,
  kind text not null check (kind in ('voice','text')),
  original_text text not null,
  original_lang text not null,
  audio_id uuid references public.audio_blobs(id) on delete set null,
  translations jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.messages(family_id, created_at);

create table public.tts_cache (
  message_id uuid not null references public.messages(id) on delete cascade,
  lang text not null,
  gender text not null,
  audio_id uuid not null references public.audio_blobs(id) on delete cascade,
  primary key (message_id, lang, gender)
);

alter table public.families enable row level security;
alter table public.members enable row level security;
alter table public.audio_blobs enable row level security;
alter table public.messages enable row level security;
alter table public.tts_cache enable row level security;

CREATE OR REPLACE FUNCTION public._auth(p_member uuid, p_token uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  select family_id into fid from members where id = p_member and token = p_token;
  if fid is null then raise exception 'not_authorized'; end if;
  return fid;
end $function$
;

CREATE OR REPLACE FUNCTION public._gen_code()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random()*length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.families where code = c);
  end loop;
  return c;
end $function$
;

CREATE OR REPLACE FUNCTION public.add_message(p_member uuid, p_token uuid, p_kind text, p_text text, p_lang text, p_audio_b64 text, p_mime text, p_translations jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid; aid uuid; mid uuid;
begin
  fid := _auth(p_member, p_token);
  if p_audio_b64 is not null then
    if length(p_audio_b64) > 4000000 then raise exception 'audio_too_large'; end if;
    insert into audio_blobs(family_id, mime, data) values (fid, p_mime, decode(p_audio_b64, 'base64')) returning id into aid;
  end if;
  insert into messages(family_id, sender_id, kind, original_text, original_lang, audio_id, translations)
    values (fid, p_member, p_kind, left(p_text, 4000), p_lang, aid, coalesce(p_translations,'{}'::jsonb)) returning id into mid;
  return mid;
end $function$
;

CREATE OR REPLACE FUNCTION public.create_family(p_family_name text, p_name text, p_relation text, p_lang text, p_gender text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare f families; m members;
begin
  insert into families(code, name) values (_gen_code(), left(p_family_name, 60)) returning * into f;
  insert into members(family_id, name, relation, language_code, voice_gender)
    values (f.id, left(p_name,40), left(p_relation,40), p_lang, coalesce(p_gender,'female')) returning * into m;
  return json_build_object('family_id', f.id, 'code', f.code, 'member_id', m.id, 'token', m.token);
end $function$
;

CREATE OR REPLACE FUNCTION public.get_audio(p_member uuid, p_token uuid, p_audio uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select json_build_object('mime', mime, 'b64', encode(data, 'base64')) from audio_blobs where id = p_audio and family_id = fid);
end $function$
;

CREATE OR REPLACE FUNCTION public.get_family(p_member uuid, p_token uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select json_build_object(
    'id', f.id, 'code', f.code, 'name', f.name,
    'members', (select coalesce(json_agg(json_build_object('id', m.id, 'name', m.name, 'relation', m.relation,
                  'language_code', m.language_code, 'voice_gender', m.voice_gender) order by m.created_at), '[]'::json)
                from members m where m.family_id = f.id))
    from families f where f.id = fid);
end $function$
;

CREATE OR REPLACE FUNCTION public.get_message(p_member uuid, p_token uuid, p_message uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select row_to_json(x) from (select id, sender_id, kind, original_text, original_lang, audio_id, translations, created_at
    from messages where id = p_message and family_id = fid) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.get_tts(p_member uuid, p_token uuid, p_message uuid, p_lang text, p_gender text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select t.audio_id from tts_cache t join messages m on m.id = t.message_id
          where t.message_id = p_message and m.family_id = fid and t.lang = p_lang and t.gender = p_gender);
end $function$
;

CREATE OR REPLACE FUNCTION public.join_family(p_code text, p_name text, p_relation text, p_lang text, p_gender text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare f families; m members;
begin
  select * into f from families where code = upper(trim(p_code));
  if f.id is null then raise exception 'family_not_found'; end if;
  if (select count(*) from members where family_id = f.id) >= 20 then raise exception 'family_full'; end if;
  insert into members(family_id, name, relation, language_code, voice_gender)
    values (f.id, left(p_name,40), left(p_relation,40), p_lang, coalesce(p_gender,'female')) returning * into m;
  return json_build_object('family_id', f.id, 'code', f.code, 'member_id', m.id, 'token', m.token);
end $function$
;

CREATE OR REPLACE FUNCTION public.list_messages(p_member uuid, p_token uuid, p_limit integer DEFAULT 200)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select coalesce(json_agg(row_to_json(x) order by x.created_at), '[]'::json) from (
    select id, sender_id, kind, original_text, original_lang, audio_id, translations, created_at
    from messages where family_id = fid order by created_at desc limit least(p_limit, 500)) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.put_tts(p_member uuid, p_token uuid, p_message uuid, p_lang text, p_gender text, p_audio_b64 text, p_mime text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid; aid uuid;
begin
  fid := _auth(p_member, p_token);
  if not exists (select 1 from messages where id = p_message and family_id = fid) then raise exception 'not_found'; end if;
  insert into audio_blobs(family_id, mime, data) values (fid, p_mime, decode(p_audio_b64, 'base64')) returning id into aid;
  insert into tts_cache(message_id, lang, gender, audio_id) values (p_message, p_lang, p_gender, aid)
    on conflict (message_id, lang, gender) do update set audio_id = excluded.audio_id;
  return aid;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_translation(p_member uuid, p_token uuid, p_message uuid, p_lang text, p_text text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  update messages set translations = translations || jsonb_build_object(p_lang, left(p_text, 4000))
  where id = p_message and family_id = fid;
end $function$
;

CREATE OR REPLACE FUNCTION public.update_member(p_member uuid, p_token uuid, p_lang text, p_gender text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform _auth(p_member, p_token);
  update members set language_code = coalesce(p_lang, language_code), voice_gender = coalesce(p_gender, voice_gender)
  where id = p_member;
end $function$
;

revoke all on function public._gen_code() from public, anon, authenticated;
revoke all on function public._auth(uuid, uuid) from public, anon, authenticated;

-- Interface text translated by Mayura, cached once per language and string-set version.
create table public.ui_strings (
  lang text not null,
  version int not null,
  strings jsonb not null,
  created_at timestamptz not null default now(),
  primary key (lang, version)
);
alter table public.ui_strings enable row level security;

create or replace function public.get_ui_strings(p_lang text, p_version int)
returns jsonb language sql security definer set search_path = public as $$
  select strings from ui_strings where lang = p_lang and version = p_version;
$$;

create or replace function public.put_ui_strings(p_lang text, p_version int, p_strings jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_lang !~ '^[a-z]{2}-IN$' then raise exception 'bad_lang'; end if;
  if pg_column_size(p_strings) > 60000 then raise exception 'too_large'; end if;
  insert into ui_strings(lang, version, strings) values (p_lang, p_version, p_strings)
  on conflict (lang, version) do update set strings = excluded.strings, created_at = now();
end $$;

-- Sarvam Prism "check-in" signal for each message (concern probability, topic, urgency).
alter table public.messages add column if not exists insight jsonb;

create or replace function public.set_insight(p_member uuid, p_token uuid, p_message uuid, p_insight jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  update messages set insight = p_insight where id = p_message and family_id = fid;
end $$;

create or replace function public.list_messages(p_member uuid, p_token uuid, p_limit int default 200)
returns json language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select coalesce(json_agg(row_to_json(x) order by x.created_at), '[]'::json) from (
    select id, sender_id, kind, original_text, original_lang, audio_id, translations, insight, created_at
    from messages where family_id = fid order by created_at desc limit least(p_limit, 500)) x);
end $$;

create or replace function public.get_message(p_member uuid, p_token uuid, p_message uuid)
returns json language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  fid := _auth(p_member, p_token);
  return (select row_to_json(x) from (select id, sender_id, kind, original_text, original_lang, audio_id, translations, insight, created_at
    from messages where id = p_message and family_id = fid) x);
end $$;
