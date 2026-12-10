CREATE TABLE knowledge_details (
  reference_id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
  body text NOT NULL DEFAULT '' CHECK(char_length(body)<=100000),
  course text NOT NULL DEFAULT '' CHECK(char_length(course)<=140),
  module text NOT NULL DEFAULT '' CHECK(char_length(module)<=140),
  tags text[] NOT NULL DEFAULT '{}' CHECK(cardinality(tags)<=20),
  review_state text NOT NULL DEFAULT 'current' CHECK(review_state IN ('current','needs-review')),
  reviewed_at timestamptz,
  document_state text CHECK(document_state IN ('prepared','sent','received','accepted','rejected')),
  document_evidence text NOT NULL DEFAULT '' CHECK(char_length(document_evidence)<=4000),
  valid_until date CHECK(valid_until BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  origin_key text, origin_path text, origin_hash text, previous_origin_hash text,
  origin_received_at timestamptz, field_hashes jsonb NOT NULL DEFAULT '{}',
  CHECK(document_state IS NULL OR document_state='prepared' OR length(btrim(document_evidence))>0),
  CHECK(document_state IS NOT NULL OR (document_evidence='' AND valid_until IS NULL)),
  CHECK((origin_key IS NULL AND origin_path IS NULL AND origin_hash IS NULL AND origin_received_at IS NULL) OR
    (origin_key IS NOT NULL AND char_length(origin_key) BETWEEN 1 AND 200 AND origin_path IS NOT NULL AND char_length(origin_path) BETWEEN 1 AND 1000 AND origin_hash ~ '^[a-f0-9]{64}$' AND origin_received_at IS NOT NULL)),
  CHECK(previous_origin_hash IS NULL OR previous_origin_hash ~ '^[a-f0-9]{64}$'),
  CHECK(jsonb_typeof(field_hashes)='object'),
  UNIQUE(owner_id,scope,reference_id),
  FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE UNIQUE INDEX knowledge_origin_identity ON knowledge_details(owner_id,scope,origin_key) WHERE origin_key IS NOT NULL;
CREATE INDEX knowledge_details_classification ON knowledge_details(owner_id,scope,course,module);
CREATE TABLE knowledge_document_history (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL, reference_id uuid NOT NULL,
  state text NOT NULL CHECK(state IN ('prepared','sent','received','accepted','rejected')),
  evidence text NOT NULL CHECK(char_length(evidence)<=4000), valid_until date,
  source text NOT NULL CHECK(source IN ('user','atena','dot')), recorded_at timestamptz NOT NULL,
  CHECK(state='prepared' OR length(btrim(evidence))>0),
  CHECK(valid_until IS NULL OR valid_until BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_details(owner_id,scope,reference_id)
);
CREATE INDEX knowledge_document_history_reference ON knowledge_document_history(owner_id,scope,reference_id,recorded_at,id);
CREATE TABLE knowledge_reading (
  owner_id uuid NOT NULL, scope text NOT NULL, reference_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0), position integer NOT NULL CHECK(position BETWEEN 0 AND 100000),
  content_hash text NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'), updated_at timestamptz NOT NULL,
  PRIMARY KEY(owner_id,scope,reference_id),
  FOREIGN KEY(owner_id,scope,reference_id) REFERENCES knowledge_references(owner_id,scope,id)
);
CREATE FUNCTION knowledge_search(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT regexp_replace(lower(normalize(value,NFD)),U&'[\0300-\036f]','','g')
$$;
CREATE FUNCTION knowledge_sort(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT coalesce(string_agg(CASE WHEN token[1] ~ '^[0-9]+$'
    THEN chr(1)||lpad(length(coalesce(nullif(ltrim(token[1],'0'),''),'0'))::text,3,'0')||coalesce(nullif(ltrim(token[1],'0'),''),'0')||chr(2)
    ELSE token[1] END,'' ORDER BY ord),'')
  FROM regexp_matches(knowledge_search(value),'([0-9]+|[^0-9]+)','g') WITH ORDINALITY AS parts(token,ord)
$$;
UPDATE schema_version SET version=12 WHERE singleton=true;
