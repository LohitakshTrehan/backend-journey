# Word count in Spark, the same job as the Go MapReduce's WordCountMap and WordCountReduce: lowercase
# runs of letters (\p{L}, as Go's unicode.IsLetter), counted. Run it with compose.yaml's spark service:
#   docker compose run --rm spark /opt/spark/bin/spark-submit /jobs/wordcount.py /data /out/spark-wordcount
import sys
from pyspark.sql import SparkSession, functions as F

books, out = sys.argv[1], sys.argv[2]
spark = SparkSession.builder.appName("wordcount").getOrCreate()
lines = spark.read.option("pathGlobFilter", "pg*.txt").text(books)
words = lines.select(F.explode(F.split(F.lower(F.col("value")), r"[^\p{L}]+")).alias("word")).where(F.col("word") != "")
counts = words.groupBy("word").count()
# One output line per word, "word count", like the Go job's output files.
counts.select(F.concat_ws(" ", "word", "count")).write.mode("overwrite").text(out)
print(f"{counts.count()} words")
spark.stop()
