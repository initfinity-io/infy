# Initfinity

Write, check, run, and ship automation flows from your terminal or your coding agent. A flow is a small text file. No account, no telemetry.

Save this as `total.fdl`:

```fdl
#fdl 1
flow "Order total"
input prices=`{"type":"array","default":[12.5,30,7.25]}`
output message=`{"type":"string"}`
sum(std.code) inputs=`["prices:any"]` outputs=`["order:any"]` source=`return { order: { total: inputs.prices.reduce((a, b) => a + b, 0) } };`
say(std.text.template) template="The order comes to {{total}} dollars."

$input.prices -> sum.prices
sum.order -> say.values
say.out -> $output.message
```

```console
$ npx -y initfinity run total.fdl --input '{"prices":[4,5]}'
succeeded: r-my9ej3oo
__input.prices = [4,5]
sum.order = {"total":9}
say.out = "The order comes to 9 dollars."
result.message = "The order comes to 9 dollars."
```

A flow starts with no access to the network or your files. If a node calls a host, the flow has to declare it, and you have to allow it with `--allow-net <host>`.

## Install

```sh
npm install -g initfinity      # installs `initfinity` and the short alias `infy`
```

It needs Node.js 22.13 or later, and is tested on Node 22 and 24, not on Bun or Deno. The [standalone binaries](https://github.com/initfinity-io/infy/releases) need no Node.js.

| To | Run |
| --- | --- |
| Start a flow from a template | `infy new "My flow"` |
| Find a node and see how to use it | `infy nodes search http`, `infy nodes describe std.http` |
| Check a flow | `infy check flows/my-flow.fdl` |
| Run it | `infy run flows/my-flow.fdl` |
| Record a run and replay it as a test | `infy test flows/my-flow.fdl --record`, then without `--record` |
| Look up an error code | `infy explain IF1001` |
| Find a command | `infy cli search "<what you want to do>"` |

The [command-line guide](https://github.com/initfinity-io/infy/blob/main/docs/command-line.md) covers the rest.

## Use it with a coding agent

Add the MCP server to your agent's settings:

```json
{
  "mcpServers": {
    "initfinity": {
      "command": "npx",
      "args": ["-y", "initfinity", "mcp"]
    }
  }
}
```

By default the tools only read. To let the agent write flows and run them, add `"--tools", "local"` to `args`. A flow it runs starts with no access to the network or files. Only you can change that, for example by also adding `"--allow-net", "api.example.com"`; the agent cannot.

Or install the skill, which teaches an agent the flow format: `npx skills add initfinity-io/infy`, or `infy agent install` inside a project.

## Running model nodes

`infy run` and `infy dev` call a model from a `std.llm` node in one of three ways:

- **Your own key.** Name the credential in the node, set `INFY_CRED_<NAME>` to the key, and allow the endpoint: `infy run flow.fdl --allow-net api.openai.com`.
- **A model server you run.** `INFY_LLM_BASE_URL=http://localhost:11434/v1 INFY_LLM_MODEL=llama3 infy run flow.fdl --allow-llm` (Ollama, LM Studio, vLLM or any OpenAI-compatible server; `INFY_LLM_KEY` if it wants one).
- **Your Initfinity account.** `infy login`, approving the `ai:use` scope, then `infy run flow.fdl --allow-llm`. The call uses your plan's AI allowance.

## Privacy

The command makes a network request only when you ask for one: signing in, a hosted command, a node reaching an address you allowed, `infy doctor` checking for a newer version (skip with `--offline`), or a project that sets `"catalog": "latest"`.

## Licenses

The CLI's own code is open source under Apache-2.0, as are the FDL parser, flow schema, node API, catalog code, plugin SDK, SDK and client. The `initfinity` npm package and the binaries also contain the engine (runtime, standard nodes, local host, toolchain), which is source-available under FSL-1.1-ALv2 and becomes Apache-2.0 two years after each release, so their license is `Apache-2.0 AND FSL-1.1-ALv2`. The node catalog data is under the Initfinity Catalog Data License.

The hosted Initfinity service it talks to is not: use of the hosted API, tokens and flows through the CLI is governed by the [Terms of Service](https://initfinity.io/terms), and these licenses do not grant rights to the service.

Initfinity is a trademark of Magos Holdings, LLC.
