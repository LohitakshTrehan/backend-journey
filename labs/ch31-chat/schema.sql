-- Chapter 31: conversations, their members, and their messages. Each conversation counts its own
-- messages: last_seq is the seq of its newest message, so the next one gets last_seq + 1.

CREATE TABLE IF NOT EXISTS conversations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS members (
  conversation_id bigint NOT NULL REFERENCES conversations (id),
  user_id text NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  conversation_id bigint NOT NULL REFERENCES conversations (id),
  seq integer NOT NULL,
  sender_id text NOT NULL,
  client_msg_id text NOT NULL,
  body text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, seq),
  -- A message the client sends again (after a lost ack) has the same client_msg_id: store it once.
  UNIQUE (conversation_id, sender_id, client_msg_id)
);
