ALTER TABLE "ranking_runs" ADD COLUMN "worker" uuid;--> statement-breakpoint
ALTER TABLE "ranking_runs" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "ranking_runs_unfinished" ON "ranking_runs" USING btree ("heartbeat_at") WHERE "ranking_runs"."status" = 'ranking';