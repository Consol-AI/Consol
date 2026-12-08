-- Fact value types: what kind of data a fact holds (count, ratio, table, …),
-- separate from source_kind (where the value came from). See
-- src/lib/facts/value-types.ts for the rules per type.
--
-- Additive only: value, value_text, key and run history are not rewritten.
-- Legacy breakdown rows (string values typed `table`) are replaced with real
-- tables by their connector's next sync.
alter table semantic_metrics
  add column if not exists value_type text,
  add column if not exists value_options jsonb not null default '{}'::jsonb;

-- Type at the time each run was written; null for runs from before types.
alter table semantic_metric_runs
  add column if not exists value_type text;

-- Connector facts: the exact key patterns the Search Console / GA adapters write.
update semantic_metrics set value_type = case
    when key in ('gsc_property', 'ga4_property') then 'identifier'
    when key like '%\_ctr\_%' or key like '%\_rate\_%' then 'ratio'
    when key like '%\_avg\_position\_%' then 'rank'
    when key like '%\_avg\_session\_duration\_%' then 'duration'
    when key like '%\_top\_%' then 'table'
    when jsonb_typeof(value) = 'number' then 'count'
    else 'text'
  end,
  value_options = case
    when key like '%\_avg\_session\_duration\_%' then '{"durationUnit":"seconds"}'::jsonb
    else value_options
  end
where value_type is null and source_kind = 'connector';

-- Workspace facts: inferred from the JSON type of the value (static facts
-- from their configured value). Every inferred type accepts its value.
update semantic_metrics m set value_type = case
    when jsonb_typeof(v.val) = 'number' then 'number'
    when jsonb_typeof(v.val) = 'boolean' then 'boolean'
    when jsonb_typeof(v.val) = 'string' and length(v.val #>> '{}') <= 4000 then 'text'
    when jsonb_typeof(v.val) in ('object', 'array', 'string') then 'json'
    -- No value yet: HTTP can return anything; manual facts with a unit are
    -- almost always numbers (e.g. pack seeds).
    when m.source_kind = 'http' then 'json'
    when coalesce(m.unit, '') <> '' then 'number'
    else 'text'
  end
from (
  select id,
    case
      when source_kind = 'static' and jsonb_typeof(source_config -> 'value') <> 'null'
        then source_config -> 'value'
      when jsonb_typeof(value) <> 'null' then value
      else null
    end as val
  from semantic_metrics
) v
where v.id = m.id and m.value_type is null;

alter table semantic_metrics alter column value_type set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'semantic_metrics_value_type_check'
  ) then
    alter table semantic_metrics add constraint semantic_metrics_value_type_check
      check (value_type in (
        'count', 'number', 'ratio', 'percent', 'currency', 'duration', 'rank',
        'identifier', 'text', 'boolean', 'table', 'json'
      ));
  end if;
end $$;
