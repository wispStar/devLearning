CREATE TABLE food.admins (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text UNIQUE NOT NULL,
 password_hash text NOT NULL, secret bytea NOT NULL, enabled boolean NOT NULL DEFAULT true,
 last_step bigint NOT NULL DEFAULT -1
);
CREATE UNIQUE INDEX single_owner ON food.admins ((true));
CREATE TABLE food.recovery_codes (
 owner_id uuid REFERENCES food.admins NOT NULL, digest text PRIMARY KEY
);
CREATE TABLE food.sessions (
 digest text PRIMARY KEY, owner_id uuid REFERENCES food.admins NOT NULL,
 created timestamptz DEFAULT now(), seen timestamptz DEFAULT now(), revoked timestamptz
);
CREATE TABLE food.audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner_id uuid REFERENCES food.admins,
 action text NOT NULL, target uuid, created timestamptz DEFAULT now()
);
CREATE TABLE food.limits (
 bucket text PRIMARY KEY, hits int NOT NULL, expires timestamptz NOT NULL
);