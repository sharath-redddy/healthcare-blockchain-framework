CREATE FUNCTION confirm_storage_upload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE storage_uploads SET confirmed=1 WHERE cid=NEW.cid;
  RETURN NEW;
END;
$$;
CREATE TRIGGER confirm_storage_upload AFTER INSERT ON records
  FOR EACH ROW EXECUTE FUNCTION confirm_storage_upload();
ALTER TABLE storage_uploads ALTER COLUMN started_at
  SET DEFAULT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS');
