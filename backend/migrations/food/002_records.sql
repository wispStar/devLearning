-- A record is the atomic unit of offline editing. Null payloads are deletion tombstones.
CREATE TABLE food.records (
 owner_id uuid REFERENCES food.admins NOT NULL,
 kind text CHECK(kind IN ('shops','pools','settings','rounds','draws','events','meals')),
 id uuid, payload jsonb, version bigint NOT NULL CHECK(version>0),
 seq bigint GENERATED ALWAYS AS IDENTITY, updated timestamptz DEFAULT now(),
 PRIMARY KEY(owner_id,kind,id), CHECK(payload IS NULL OR (payload->>'id')::uuid=id)
);
CREATE INDEX changes ON food.records(owner_id,seq);
CREATE UNIQUE INDEX meal_draw ON food.records(owner_id,(payload->>'drawId')) WHERE kind='meals';
CREATE UNIQUE INDEX meal_round ON food.records(owner_id,(payload->>'roundId')) WHERE kind='meals';
CREATE UNIQUE INDEX poi ON food.records(owner_id,(payload->>'provider'),(payload->>'poi'))
 WHERE kind='shops' AND payload->>'poi'<>'';
CREATE UNIQUE INDEX settings ON food.records(owner_id) WHERE kind='settings' AND payload IS NOT NULL;
CREATE TABLE food.operations (
 owner_id uuid REFERENCES food.admins NOT NULL, id uuid, result jsonb NOT NULL,
 created timestamptz DEFAULT now(), PRIMARY KEY(owner_id,id)
);
CREATE TABLE food.conflicts (
 owner_id uuid REFERENCES food.admins NOT NULL, id uuid, local_data jsonb NOT NULL,
 remote_data jsonb NOT NULL, created timestamptz DEFAULT now(), PRIMARY KEY(owner_id,id)
);
CREATE TABLE food.shares (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid REFERENCES food.admins,
 digest text UNIQUE NOT NULL, pool_id uuid, snapshot jsonb,
 expires timestamptz NOT NULL, revoked timestamptz,
 CHECK((pool_id IS NULL)<>(snapshot IS NULL))
);
CREATE INDEX share_expiry ON food.shares(expires);