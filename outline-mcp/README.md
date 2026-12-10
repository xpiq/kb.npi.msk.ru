# Outline ML KB MCP gateway

This is a narrow, remote HTTP MCP server for an existing Outline API token. It does not create
Outline users or tokens and never exposes the Outline token through an MCP response.

## Safety boundary

- Read-only tools can access every collection available to the existing Outline token.
- `create_document_ml_kb` always injects the server-resolved `🤖ML KB` collection ID.
- `update_document_ml_kb` reads the authoritative document first and rejects it unless its
  `collectionId` equals the resolved `🤖ML KB` ID.
- No delete, archive, move, collection, permission, or raw API passthrough tool exists.
- Attachment writes are intentionally not exposed until the live Outline attachment response is
  captured and its document association can be verified.

## Run (after approval)

Provide the two secret *file paths* in the environment. `MCP_CLIENT_TOKEN_FILE` is the incoming
bearer credential for ChatGPT or the reverse proxy; it is unrelated to Outline. A tunnel or proxy
may terminate client authentication only if it provides an equivalent verified boundary.

```sh
OUTLINE_TOKEN_FILE=/secure/path/existing-outline-token \
MCP_CLIENT_TOKEN_FILE=/secure/path/mcp-client-token \
npm start
```

The MCP endpoint is `POST /mcp`. Configure ChatGPT with its HTTPS endpoint or Secure MCP Tunnel;
do not expose this development listener directly on the Internet.

## First verification

Call `outline_status`. It invokes `collections.list` with the existing token, finds exactly one
collection with the expected name, and reports only its ID and name. It fails closed for zero or
multiple matches.
