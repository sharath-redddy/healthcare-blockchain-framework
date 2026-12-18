CREATE TRIGGER IF NOT EXISTS confirm_storage_upload AFTER INSERT ON records
      BEGIN
        UPDATE storage_uploads SET confirmed=1 WHERE cid=NEW.cid;
      END;
