CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"series_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"seed" text NOT NULL,
	"map_id" text NOT NULL,
	"engine_version" text NOT NULL,
	"player_bot" text NOT NULL,
	"played_at" timestamp (3) with time zone,
	"winner" text,
	"reason" text,
	"turns" integer,
	"log_hash" text,
	CONSTRAINT "matches_position_unique" UNIQUE("series_id","position"),
	CONSTRAINT "matches_seed_unique" UNIQUE("series_id","seed"),
	CONSTRAINT "matches_position_valid" CHECK ("matches"."position" >= 1),
	CONSTRAINT "matches_seed_valid" CHECK ("matches"."seed" ~ '^[0-9a-f]{6}$'),
	CONSTRAINT "matches_player_bot_valid" CHECK ("matches"."player_bot" in ('A', 'B')),
	CONSTRAINT "matches_winner_valid" CHECK ("matches"."winner" in ('A', 'B')),
	CONSTRAINT "matches_reason_valid" CHECK ("matches"."reason" in ('destroyed', 'turn-limit')),
	CONSTRAINT "matches_turns_valid" CHECK ("matches"."turns" >= 1),
	CONSTRAINT "matches_log_hash_valid" CHECK ("matches"."log_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "matches_result_complete" CHECK (num_nonnulls("matches"."played_at", "matches"."reason", "matches"."turns", "matches"."log_hash") = 4
        or num_nonnulls("matches"."played_at", "matches"."reason", "matches"."turns", "matches"."log_hash", "matches"."winner") = 0)
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"google_subject" text,
	"name" text,
	"built_in" boolean DEFAULT false NOT NULL,
	"rating" double precision DEFAULT 1200 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "players_google_subject_unique" UNIQUE("google_subject"),
	CONSTRAINT "players_name_valid" CHECK ("players"."name" collate "C" ~ '^(?=[0-9_-]*[A-Za-z])[A-Za-z0-9_-]{3,20}$'),
	CONSTRAINT "players_name_reserved" CHECK (case when "players"."built_in"
        then "players"."name" is not null and "players"."name" in ('Charger', 'Sentry', 'Hunter')
        else "players"."name" is null or lower("players"."name" collate "C") not in ('charger', 'sentry', 'hunter')
      end),
	CONSTRAINT "players_google_subject_valid" CHECK (case when "players"."built_in"
        then "players"."google_subject" is null
        else "players"."google_subject" is not null and length("players"."google_subject") between 1 and 255
      end),
	CONSTRAINT "players_rating_finite" CHECK ("players"."rating" > '-Infinity' and "players"."rating" < 'Infinity')
);
--> statement-breakpoint
CREATE TABLE "ranking_runs" (
	"version_id" uuid PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'ranking' NOT NULL,
	"heartbeat_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"rating_before" double precision,
	"rating_after" double precision,
	"rank" integer,
	CONSTRAINT "ranking_runs_status_valid" CHECK ("ranking_runs"."status" in ('ranking', 'ranked', 'failed')),
	CONSTRAINT "ranking_runs_result_complete" CHECK (case when "ranking_runs"."status" = 'ranked'
        then num_nonnulls("ranking_runs"."rating_before", "ranking_runs"."rating_after", "ranking_runs"."rank") = 3
        else num_nonnulls("ranking_runs"."rating_after", "ranking_runs"."rank") = 0
      end),
	CONSTRAINT "ranking_runs_ratings_finite" CHECK ("ranking_runs"."rating_before" > '-Infinity' and "ranking_runs"."rating_before" < 'Infinity' and "ranking_runs"."rating_after" > '-Infinity' and "ranking_runs"."rating_after" < 'Infinity'),
	CONSTRAINT "ranking_runs_rank_valid" CHECK ("ranking_runs"."rank" >= 1)
);
--> statement-breakpoint
CREATE TABLE "series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"opponent_id" uuid NOT NULL,
	"opponent_version_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"finished_at" timestamp (3) with time zone,
	"opponent_rating" double precision,
	"rating_change" double precision,
	CONSTRAINT "series_opponent_unique" UNIQUE("version_id","opponent_id"),
	CONSTRAINT "series_position_unique" UNIQUE("version_id","position"),
	CONSTRAINT "series_not_against_self" CHECK ("series"."player_id" <> "series"."opponent_id"),
	CONSTRAINT "series_position_valid" CHECK ("series"."position" >= 1),
	CONSTRAINT "series_result_complete" CHECK (num_nonnulls("series"."finished_at", "series"."opponent_rating", "series"."rating_change") in (0, 3)),
	CONSTRAINT "series_ratings_finite" CHECK ("series"."opponent_rating" > '-Infinity' and "series"."opponent_rating" < 'Infinity' and "series"."rating_change" > '-Infinity' and "series"."rating_change" < 'Infinity')
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "sessions_token_hash_valid" CHECK ("sessions"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "sessions_expiry_valid" CHECK ("sessions"."expires_at" > "sessions"."created_at")
);
--> statement-breakpoint
CREATE TABLE "versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"bot_name" text NOT NULL,
	"script" jsonb NOT NULL,
	"active" boolean NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "versions_player_number_unique" UNIQUE("player_id","number"),
	CONSTRAINT "versions_id_player_unique" UNIQUE("id","player_id"),
	CONSTRAINT "versions_number_valid" CHECK ("versions"."number" >= 1),
	CONSTRAINT "versions_bot_name_valid" CHECK (char_length("versions"."bot_name") between 1 and 40),
	CONSTRAINT "versions_script_valid" CHECK (jsonb_typeof("versions"."script") = 'object' and "versions"."script" ? 'astVersion')
);
--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_series_id_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."series"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_runs" ADD CONSTRAINT "ranking_runs_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_version_id_ranking_runs_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."ranking_runs"("version_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_version_fk" FOREIGN KEY ("version_id","player_id") REFERENCES "public"."versions"("id","player_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_opponent_version_fk" FOREIGN KEY ("opponent_version_id","opponent_id") REFERENCES "public"."versions"("id","player_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "players_name_unique" ON "players" USING btree (lower("name" collate "C"));--> statement-breakpoint
CREATE UNIQUE INDEX "versions_one_active" ON "versions" USING btree ("player_id") WHERE "versions"."active";