-- Rows that never change again. `schema.ts` can't describe triggers, so these are only here.
-- A migration that has to fill a new column of old versions can disable their trigger for that.
CREATE FUNCTION "refuse_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'a stored row of % can not be changed or removed', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
-- Compares whole rows, so a column that is added later is protected too.
CREATE TRIGGER "versions_keep" BEFORE UPDATE ON "versions" FOR EACH ROW
  WHEN (to_jsonb(OLD) - 'active' IS DISTINCT FROM to_jsonb(NEW) - 'active')
  EXECUTE FUNCTION "refuse_change"();
--> statement-breakpoint
CREATE TRIGGER "versions_keep_all" BEFORE DELETE ON "versions" FOR EACH ROW
  EXECUTE FUNCTION "refuse_change"();
--> statement-breakpoint
CREATE TRIGGER "matches_keep_result" BEFORE UPDATE OR DELETE ON "matches" FOR EACH ROW
  WHEN (OLD."played_at" IS NOT NULL) EXECUTE FUNCTION "refuse_change"();
--> statement-breakpoint
CREATE TRIGGER "series_keep_result" BEFORE UPDATE OR DELETE ON "series" FOR EACH ROW
  WHEN (OLD."finished_at" IS NOT NULL) EXECUTE FUNCTION "refuse_change"();
--> statement-breakpoint
CREATE TRIGGER "versions_keep_table" BEFORE TRUNCATE ON "versions"
  EXECUTE FUNCTION "refuse_change"();
--> statement-breakpoint
CREATE TRIGGER "matches_keep_table" BEFORE TRUNCATE ON "matches"
  EXECUTE FUNCTION "refuse_change"();
