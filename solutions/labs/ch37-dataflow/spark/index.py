# The inverted index in Spark, the same job as IndexMap and IndexReduce: for each word, how many books
# hold it, then their file names, sorted.
#   docker compose run --rm spark /opt/spark/bin/spark-submit /jobs/index.py /data /out/spark-index
import sys
from pyspark.sql import SparkSession, functions as F

books, out = sys.argv[1], sys.argv[2]
spark = SparkSession.builder.appName("index").getOrCreate()
lines = spark.read.option("pathGlobFilter", "pg*.txt").text(books).withColumn("book", F.regexp_extract(F.input_file_name(), r"([^/]+)$", 1))
words = lines.select("book", F.explode(F.split(F.lower(F.col("value")), r"[^\p{L}]+")).alias("word")).where(F.col("word") != "")
index = words.groupBy("word").agg(F.array_sort(F.collect_set("book")).alias("books"))
index.select(F.concat_ws(" ", "word", F.size("books").cast("string"), F.concat_ws(",", "books"))).write.mode("overwrite").text(out)
print(f"{index.count()} words")
spark.stop()
