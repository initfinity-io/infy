---
"@initfinity/runtime": patch
---

Fix a run that resumes after an approval timeout has passed starting the node on the timeout path twice. The node's handler ran two times and its output was logged twice, the second after the run had finished.
