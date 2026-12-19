---
'@initfinity/cli': minor
'@initfinity/client': minor
---

`initfinity usage` shows how much of your AI allowance is used this month and this week, in percent, on a paid plan. The client's `Usage` type gains an optional `aiAllowance`, which is null on Free. A `fair_use_reached` refusal from the AI route now carries `window` and `resetAt`, which the API document describes.
