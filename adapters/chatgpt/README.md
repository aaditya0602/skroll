# Skroll with ChatGPT

**Status: the live ChatGPT connection has not been tested.** The MCP server is tested locally with
the MCP SDK client only. Steps below follow OpenAI's documentation and may have changed.

## Check your plan first

OpenAI's help page lists custom MCP connections for **Business, Enterprise and Edu, on the web
only**. It does not list Plus or Pro. If you are on Plus or Pro, do not expect this to work; use the
portable HTML file below.

## Connect through the Secure MCP Tunnel

ChatGPT cannot reach a server on your PC directly: it needs a public HTTPS endpoint or OpenAI's
Secure MCP Tunnel. Use the tunnel; do not expose Skroll to the public internet.

1. Create a tunnel at <https://platform.openai.com/settings/organization/tunnels> and copy its
   `tunnel_id`.
2. Create a runtime API key for `tunnel-client` and set it as `CONTROL_PLANE_API_KEY`. Do not put it
   in this repo.
3. Point the tunnel at Skroll over stdio (no port, no token to manage):

       tunnel-client init --sample sample_mcp_stdio_local --profile skroll --tunnel-id <tunnel_id> \
         --mcp-command "node --disable-warning=ExperimentalWarning <repo>/src/mcp/main.ts"
       tunnel-client doctor --profile skroll --explain
       tunnel-client run --profile skroll

4. In ChatGPT, add a custom MCP server, choose **Tunnel** as the connection and pick your tunnel.

Flag names can differ between `tunnel-client` versions; check `tunnel-client help`. Guide:
<https://developers.openai.com/api/docs/guides/secure-mcp-tunnels>.

### HTTP instead of stdio

`node --disable-warning=ExperimentalWarning <repo>/src/mcp/main.ts --http 3917` serves
`http://127.0.0.1:3917/mcp` and requires `Authorization: Bearer <token>` (printed at start, or set
`SKROLL_TOKEN`). Use `--mcp-server-url` in place of `--mcp-command`. You then also have to get that
header through the tunnel, which we have not tried, so prefer stdio.

## What ChatGPT sees

Task packets include excerpts of your course material, so they pass through your OpenAI account.

## Fallback: portable HTML

Works without any connection. Author lessons with another host (for example the Claude Code skill),
then:

    node --disable-warning=ExperimentalWarning <repo>/src/cli/main.ts export <course> --out course.html

Open `course.html` in a browser, on desktop or phone. It holds your course material: keep it private.
