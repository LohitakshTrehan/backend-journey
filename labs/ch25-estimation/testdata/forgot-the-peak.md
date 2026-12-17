# Estimate: the notes app, with the peak factor forgotten

The peak claims are the day's averages. `node check.mjs` must catch them.

```json
{
  "inputs": {
    "dailyActiveUsers": 10000000,
    "readsPerUser": 20,
    "writesPerUser": 2,
    "peakFactor": 3,
    "bytesPerWrite": 2000,
    "bytesPerRead": 8000,
    "years": 5,
    "replication": 3,
    "hotFraction": 0.2,
    "perServerPerSecond": 1000,
    "targetUtilization": 0.7,
    "spares": 1
  },
  "claims": {
    "readsPerSecond": 2300,
    "writesPerSecond": 230,
    "peakReadsPerSecond": 2315,
    "peakWritesPerSecond": 231,
    "storageBytes": "219 TB",
    "peakEgressBytesPerSecond": "56 MB/s",
    "cacheBytes": "320 GB",
    "servers": 12
  }
}
```
