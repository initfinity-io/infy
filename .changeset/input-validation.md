---
'@initfinity/flow-schema': minor
'@initfinity/runtime': minor
'@initfinity/cli': minor
---

Inputs are checked before a run starts. The runtime exports `validateInputs`, with a `strict` mode for tools and the command line and a `coerce` mode that reads text the way a web form sends it. `infy run` now fills in the defaults a flow declares and checks the inputs even when `--input` is not given: it stops with IF2101 when a required input is missing, IF2102 when a value has the wrong type, and IF2103 when a value is for an input the flow does not declare, which includes every value given to a flow that declares no inputs. A flow that has required inputs without defaults no longer runs without them. A webhook trigger can set `inputMode` to `strict` or `coerce`, and `infy dev` then answers 422 to a payload that does not fit; without it, nothing changes. A rule in a flow's inputs that is not checked, such as `multipleOf`, gives the warning IF1409.
