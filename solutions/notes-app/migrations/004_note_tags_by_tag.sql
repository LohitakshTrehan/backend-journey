-- Chapter 12: find a tag's notes without reading every row of note_tags. The primary key starts with
-- note_id, so it can't help with "which notes have tag 7?". This index starts with tag_id, and includes
-- note_id, so Postgres answers from the index alone.
CREATE INDEX note_tags_tag_id_idx ON note_tags (tag_id, note_id);
