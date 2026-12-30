-- Takes sql/121 back: the two functions, the table with its requests, and the e-mail text go; the closed file is written as sql/118 wrote it.
begin;

create or replace function public.keep_closed_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_by     uuid;
  v_at     timestamptz;
begin
  select n.reason, n.noted_by, n.noted_at into v_reason, v_by, v_at
    from public.closed_file_reasons n where n.profile_id = old.id and n.noted_at > now() - interval '1 hour';
  if old.status = 'removed' and old.removed_reason is not null then
    if v_reason is null then
      v_reason := old.removed_reason; v_by := old.removed_by; v_at := old.removed_at;
    elsif v_reason <> old.removed_reason then      -- on hold first, then deleted for good: both reasons stay
      v_reason := v_reason || E'\nEarlier, when put on hold: ' || old.removed_reason;
    end if;
  end if;
  if v_reason is null then
    return old;
  end if;

  insert into public.closed_files (profile_id, name, company, email, country, role, registered_at, reason, deleted_by, deleted_at,
                                   listings, messages, deals)
  values (old.id, concat_ws(' ', old.first_name, old.last_name), old.company, old.email, old.country, old.role, old.created_at,
          v_reason, v_by, coalesce(v_at, now()),
          coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from public.listings l where l.user_id = old.id), '[]'::jsonb),
          coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'listing_ref', l.reference_number, 'commodity', l.commodity, 'subject', m.subject,
                                                        'body', m.body, 'status', m.status, 'written_at', m.created_at) order by m.created_at)
                      from public.messages m left join public.listings l on l.id = m.listing_id
                     where m.sender_id = old.id
                       and not exists (select 1 from public.message_forward_log f where f.message_id = m.id)), '[]'::jsonb),
          coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'listing_ref', d.listing_ref, 'stage', d.stage, 'opened_at', d.opened_at,
                                                        'side', case when d.owner_id = old.id then 'poster' else 'other side' end) order by d.opened_at)
                      from public.deals d where old.id in (d.owner_id, d.counterparty_id)), '[]'::jsonb))
  on conflict (profile_id) do nothing;
  return old;
end;
$$;
revoke all on function public.keep_closed_file() from public, anon, authenticated;

drop function if exists public.request_account_closure(text);
drop function if exists public.withdraw_account_closure();
drop table if exists public.account_closure_requests;
drop function if exists public.may_see_closure_request(uuid);
delete from public.email_templates where template_key = 'operator_closure_request';

commit;
