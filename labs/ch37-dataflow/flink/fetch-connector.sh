#!/bin/sh
# Downloads Flink's Kafka connector for SQL into flink/lib/, once. compose.yaml mounts it into Flink.
set -eu
cd "$(dirname "$0")"
mkdir -p lib
JAR=flink-sql-connector-kafka-5.1.0-2.3.jar
[ -s "lib/$JAR" ] || curl -sSfL -o "lib/$JAR" "https://repo1.maven.org/maven2/org/apache/flink/flink-sql-connector-kafka/5.1.0-2.3/$JAR"
ls -l lib
