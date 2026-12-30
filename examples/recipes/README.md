# Recipes

Three flows that do a real job. Copy one, change the address in it, and run it. They need no Initfinity account.

| Recipe                                 | What it does                                                                    | What it may reach                         |
| -------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------- |
| [`uptime-check.fdl`](uptime-check.fdl) | Checks a website, and posts to chat only when it is down                        | the website, your chat webhook            |
| [`daily-digest.fdl`](daily-digest.fdl) | Reads a feed, has a model summarize it, and posts it with the links             | the feed, a model, your chat webhook      |
| [`issue-triage.fdl`](issue-triage.fdl) | Suggests bug, feature, or question for the newest issues of a GitHub repository | `api.github.com` (it only reads), a model |

Install the command with `npm install -g initfinity`, and run these from this folder. A flow starts with no access, so each command names the hosts the flow may reach.

## Before you start

**Chat webhook** (uptime check and daily digest). Create an incoming webhook in Slack and put its address in an environment variable. The flow holds only the name `chat-webhook`, never the address:

```sh
export INFY_CRED_CHAT_WEBHOOK='https://hooks.slack.com/services/...'
```

For Discord, add `/slack` to the end of the webhook address, change `hooks.slack.com` to `discord.com` in the flow, and allow that host instead.

**Model** (daily digest and issue triage). Name any server that speaks the OpenAI chat format, such as Ollama on your own machine:

```sh
export INFY_LLM_BASE_URL=http://localhost:11434/v1
export INFY_LLM_MODEL=qwen2.5:7b
```

Set `INFY_LLM_KEY` too if the server needs a key.

## Uptime check

```sh
infy run uptime-check.fdl --allow-net example.com --allow-net hooks.slack.com
```

When the site is up, `result.status` is 200 and nothing is sent. To see the alert, change the address in `site` to a page that does not exist. The flow remembers nothing between runs, so it sends a message each time it finds the site down.

## Daily digest

```sh
infy run daily-digest.fdl --allow-net news.ycombinator.com --allow-net hooks.slack.com --allow-llm
```

The model sees only the headlines and writes the summary. The flow adds the links from the feed itself. This posts to your chat every time you run it.

## Issue triage

```sh
infy run issue-triage.fdl --allow-net api.github.com --allow-llm
```

`result.report` lists each issue with a suggested label and a short reason. Nothing changes on GitHub, and a public repository needs no token. Anyone can write an issue, so the flow accepts only its three labels from the model and marks everything else `unsure`. Suggestions can be wrong, above all with a small model.

## Running on a schedule

`infy run` runs a flow once. The `trigger` line in the first two flows is the schedule a hosted copy uses. On your own machine, start the same command from `cron` or another scheduler.
