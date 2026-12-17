# Fabric notebook source

# METADATA ********************

# META {
# META   "kernel_info": {
# META     "name": "synapse_pyspark"
# META   },
# META   "dependencies": {
# META     "lakehouse": {
# META       "default_lakehouse": "1d3debf4-ae91-4ffc-ad89-2f77f41858b0",
# META       "default_lakehouse_name": "LH_ContosoCoffee",
# META       "default_lakehouse_workspace_id": "9aba7003-70a1-4fba-b68c-fd8401a4a7ea"
# META     }
# META   }
# META }

# CELL ********************

from pyspark.sql import functions as F

# Source: Contoso Coffee dummy data (CC BY 4.0), not real customer data.
orders = (
    spark.read.option("header", True)
    .option("mode", "FAILFAST")
    .csv("Files/contoso_coffee/data/01_retail_ec/orders/orders_*.csv")
)
required = {"order_id", "order_datetime", "channel", "total_incl_tax"}
missing = required - set(orders.columns)
if missing:
    raise ValueError(f"Missing order columns: {sorted(missing)}")

typed = orders.select(
    "order_id",
    "channel",
    F.to_timestamp("order_datetime", "yyyy-MM-dd HH:mm:ss").alias("ordered_at"),
    F.col("total_incl_tax").cast("decimal(18,2)").alias("sales"),
)
invalid = typed.filter(
    F.col("order_id").isNull()
    | F.col("channel").isNull()
    | F.col("ordered_at").isNull()
    | F.col("sales").isNull()
)
if invalid.limit(1).count():
    raise ValueError("Orders contain an invalid identifier, date, channel or sales amount")

monthly = (
    typed.withColumn("month", F.date_format("ordered_at", "yyyy-MM"))
    .groupBy("month", "channel")
    .agg(
        F.count("*").cast("int").alias("order_count"),
        F.sum("sales").cast("decimal(18,2)").alias("total_sales"),
    )
    .withColumn("id", F.concat_ws("|", "month", "channel"))
    .withColumn("year", F.substring("month", 1, 4).cast("int"))
    .select("id", "year", "month", "channel", "order_count", "total_sales")
)
monthly.write.format("delta").mode("overwrite").saveAsTable("contoso_monthly_sales")
result = spark.table("contoso_monthly_sales")
print(f"contoso_monthly_sales: {result.count()} rows")
display(result.orderBy("month", "channel"))


# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "synapse_pyspark"
# META }
