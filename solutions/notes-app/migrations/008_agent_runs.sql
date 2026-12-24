-- Chapter 46: agent runs, and every step each one took.

-- One row per run: the task, where it stands, and its conversation so far, so a run that waits for
-- the user's approval can carry on in another request, on another server.
CREATE TABLE agent_runs (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  task        text        NOT NULL,
  status      text        NOT NULL CHECK (status IN ('running', 'waiting', 'done', 'stopped', 'failed')),
  stop_reason text,                     -- stopped: step_limit, budget, cancelled, model_error; failed: internal; done: length
  messages    jsonb       NOT NULL,     -- the conversation: user, assistant with tool calls, tool results
  pending     jsonb,                    -- the reply's tool calls, while one of them waits for approval
  steps       integer     NOT NULL DEFAULT 0,  -- model calls so far
  seen        jsonb       NOT NULL DEFAULT '{}', -- each note's updated_at when the agent last saw it
  answer      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_runs_user ON agent_runs (user_id, created_at);

-- The trace: one row per model call, tool call and decision, in order.
CREATE TABLE agent_steps (
  run_id        uuid        NOT NULL REFERENCES agent_runs (id) ON DELETE CASCADE,
  n             integer     NOT NULL,
  kind          text        NOT NULL CHECK (kind IN ('model', 'tool', 'approved', 'rejected')),
  name          text,                   -- the tool's name, or the model's
  input         jsonb,
  output        jsonb,
  input_tokens  integer     NOT NULL DEFAULT 0,
  output_tokens integer     NOT NULL DEFAULT 0,
  cost_micros   bigint      NOT NULL DEFAULT 0,
  ms            integer     NOT NULL DEFAULT 0,
  at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, n)
);
