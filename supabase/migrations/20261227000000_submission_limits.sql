-- Keeps one person from flooding feedback or a show's votes. The limits count everyone together,
-- so nothing about who sent what is stored. Safe to run twice.

-- Feedback: sizes a little over what the form allows, and at most 200 messages an hour.
alter table public.feedback drop constraint if exists feedback_sizes;
alter table public.feedback add constraint feedback_sizes check (
  char_length(thoughts) <= 1000
  and char_length(coalesce(name, '')) <= 200
  and char_length(coalesce(email, '')) <= 320
) not valid; -- leaves messages already sent alone

create index if not exists feedback_created_at_idx on public.feedback (created_at);

create or replace function public.limit_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The sender could otherwise backdate a message to slip past the count.
  new.created_at := now();
  if (select count(*) from public.feedback where created_at > now() - interval '1 hour') >= 200 then
    raise sqlstate 'PT429' using message = 'Too many messages right now. Please try again later.';
  end if;
  return new;
end;
$$;

drop trigger if exists limit_feedback on public.feedback;
create trigger limit_feedback before insert on public.feedback
  for each row execute function public.limit_feedback();

-- Votes: at most 30 an hour for each show. More are ignored.
alter table public.event_analytics
  add column if not exists votes_hour    timestamptz,
  add column if not exists votes_in_hour int not null default 0;

create or replace function public.increment_event_upvote(p_event_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.event_analytics as a (event_id, upvotes, votes_hour, votes_in_hour, updated_at)
  values (p_event_id, 1, date_trunc('hour', now()), 1, now())
  on conflict (event_id) do update
    set upvotes       = a.upvotes + 1,
        votes_in_hour = case when a.votes_hour = excluded.votes_hour then a.votes_in_hour + 1 else 1 end,
        votes_hour    = excluded.votes_hour,
        updated_at    = now()
    where a.votes_hour is distinct from excluded.votes_hour or a.votes_in_hour < 30;
$$;

create or replace function public.increment_event_downvote(p_event_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.event_analytics as a (event_id, downvotes, votes_hour, votes_in_hour, updated_at)
  values (p_event_id, 1, date_trunc('hour', now()), 1, now())
  on conflict (event_id) do update
    set downvotes     = a.downvotes + 1,
        votes_in_hour = case when a.votes_hour = excluded.votes_hour then a.votes_in_hour + 1 else 1 end,
        votes_hour    = excluded.votes_hour,
        updated_at    = now()
    where a.votes_hour is distinct from excluded.votes_hour or a.votes_in_hour < 30;
$$;
