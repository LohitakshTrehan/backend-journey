-- Chapter 37: the click counts of cmd/clicks, in Flink SQL. One-minute tumbling windows in event
-- time, with a watermark 10 seconds behind the newest event, as the Go processor's MaxDelay.
--   docker compose exec jobmanager ./bin/sql-client.sh -f /jobs/clicks.sql
SET 'execution.runtime-mode' = 'streaming';
SET 'parallelism.default' = '1';
SET 'table.dml-sync' = 'true';

CREATE TABLE clicks (
  `offset` BIGINT,
  `time`   TIMESTAMP_LTZ(3),
  `key`    STRING,
  WATERMARK FOR `time` AS `time` - INTERVAL '10' SECOND
) WITH (
  'connector' = 'kafka',
  'topic' = 'clicks',
  'properties.bootstrap.servers' = 'kafka:9092',
  'scan.startup.mode' = 'earliest-offset',
  'scan.bounded.mode' = 'latest-offset',
  'format' = 'json',
  'json.timestamp-format.standard' = 'ISO-8601'
);

CREATE TABLE counts (
  window_start TIMESTAMP(3),
  `key`        STRING,
  cnt          BIGINT
) WITH (
  'connector' = 'filesystem',
  'path' = 'file:///out/flink-clicks',
  'format' = 'csv'
);

INSERT INTO counts
SELECT window_start, `key`, COUNT(*)
FROM TABLE(TUMBLE(TABLE clicks, DESCRIPTOR(`time`), INTERVAL '1' MINUTE))
GROUP BY window_start, window_end, `key`;
