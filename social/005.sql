-- A share is a text snapshot copied into a message or a post.
-- It carries the same audience and lifetime as its containing row.
ALTER TABLE messages ADD COLUMN snapshot TEXT;
ALTER TABLE posts ADD COLUMN snapshot TEXT;
