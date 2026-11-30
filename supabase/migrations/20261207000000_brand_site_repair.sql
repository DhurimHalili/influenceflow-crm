-- Brand websites and names, repaired (Nov 2026).
-- Websites pasted from a Google result kept the tracking query ("…/?srsltid=AYCX…", "?gclid=…") or the
-- scheme, and names read from a two-script site title kept it whole ("Whaee哇鹅_品牌出海全渠道营销云", "乔思伯JONSBO").
-- The app cleans both on every save now (cleanWebsite / cleanName); this fixes rows saved before.
-- Idempotent: a clean row matches no WHERE clause.

update public.brands
set domain = regexp_replace(regexp_replace(regexp_replace(domain, '^https?://(www\.)?', '', 'i'), '[?#].*$', ''), '/+$', '')
where domain ~ '[?#]' or domain ~* '^https?://';

update public.brands
set name = btrim(regexp_replace(regexp_replace(name, '[　-鿿가-힯＀-￯]+', ' ', 'g'), '\s*_.*$', ''))
where name ~ '[　-鿿가-힯＀-￯]' and name ~* '[a-z]{2}';

update public.seen_brands
set name = btrim(regexp_replace(regexp_replace(name, '[　-鿿가-힯＀-￯]+', ' ', 'g'), '\s*_.*$', ''))
where name ~ '[　-鿿가-힯＀-￯]' and name ~* '[a-z]{2}';
