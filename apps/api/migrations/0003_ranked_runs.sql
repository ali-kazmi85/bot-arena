-- More rows that never change again, with the function of 0001. That a series has ten played
-- matches before it's finished, and gets no more, would take queries of other tables. The code
-- stores all of that in one transaction instead.
CREATE TRIGGER "ranking_runs_keep_result" BEFORE UPDATE OR DELETE ON "ranking_runs" FOR EACH ROW
  WHEN (OLD."status" = 'ranked') EXECUTE FUNCTION "refuse_change"();
--> statement-breakpoint
-- The engine version can still change, because a run can be continued by a later release.
CREATE TRIGGER "matches_keep_setup" BEFORE UPDATE ON "matches" FOR EACH ROW
  WHEN ((OLD."id", OLD."series_id", OLD."position", OLD."seed", OLD."player_bot")
    IS DISTINCT FROM (NEW."id", NEW."series_id", NEW."position", NEW."seed", NEW."player_bot"))
  EXECUTE FUNCTION "refuse_change"();
