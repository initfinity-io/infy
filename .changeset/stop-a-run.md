---
'@initfinity/cli': patch
---

**Fixed:** Ctrl-C now stops `initfinity run`, `initfinity trigger fire`, and `initfinity tools call` while a node is still working, such as a model or a website that is slow to answer. The run ends as canceled, with exit code 12. Before, the first Ctrl-C did nothing.
