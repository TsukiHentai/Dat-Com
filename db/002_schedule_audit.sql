CREATE TABLE IF NOT EXISTS pickup_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups,
  pickup_date date NOT NULL,
  member_id uuid NOT NULL REFERENCES members,
  paid boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES sessions,
  updated_by uuid REFERENCES sessions,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, pickup_date, member_id)
);

ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS subject_id text;
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS changes jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'success';
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS actor_label text NOT NULL DEFAULT 'Phiên nhóm · chưa xác định';
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS ip_address text;
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS device_label text NOT NULL DEFAULT 'Thiết bị chưa xác định';

CREATE INDEX IF NOT EXISTS pickup_assignments_week
  ON pickup_assignments (group_id, pickup_date);
CREATE INDEX IF NOT EXISTS activity_logs_group_created
  ON activity_logs (group_id, created_at DESC, id DESC);
ALTER TABLE pickup_assignments ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION reject_activity_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'activity_logs is append-only';
END;
$$;

DROP TRIGGER IF EXISTS activity_logs_append_only ON activity_logs;
CREATE TRIGGER activity_logs_append_only
  BEFORE UPDATE OR DELETE ON activity_logs
  FOR EACH ROW EXECUTE FUNCTION reject_activity_log_mutation();
