import { appendFile, mkdir, readFile } from "node:fs/promises";
import http from "node:http";
import { dirname, resolve } from "node:path";
import { createPayload, PolicyError, requireMlKbDocument, resolveMlKbCollection, updatePayload } from "./policy.mjs";

const baseUrl = (process.env.OUTLINE_BASE_URL || "https://wiki.npi.msk.ru").replace(/\/$/, "");
const collectionName = process.env.ML_KB_COLLECTION_NAME || "🤖ML KB";
const auditLog = resolve(process.env.MCP_AUDIT_LOG || "./var/write-audit.jsonl");

async function secretFromFile(variable) {
  const file = process.env[variable];
  if (!file) throw new Error(`${variable} must point to a secret file.`);
  const value = (await readFile(file, "utf8")).trim();
  if (!value) throw new Error(`${variable} secret file is empty.`);
  return value;
}

const outlineToken = await secretFromFile("OUTLINE_TOKEN_FILE");
const clientToken = await secretFromFile("MCP_CLIENT_TOKEN_FILE");

async function outline(method, body = {}) {
  const response = await fetch(`${baseUrl}/api/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${outlineToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) {
    throw new Error(`Outline ${method} failed (${response.status}): ${payload.message || "unknown error"}`);
  }
  return payload.data;
}

let allowedCollection;
async function mlKbCollection() {
  if (!allowedCollection) {
    allowedCollection = resolveMlKbCollection(await outline("collections.list"), collectionName);
  }
  return allowedCollection;
}

async function audit(operation, outcome, details = {}) {
  await mkdir(dirname(auditLog), { recursive: true });
  await appendFile(auditLog, `${JSON.stringify({ at: new Date().toISOString(), operation, outcome, ...details })}\n`, { mode: 0o600 });
}

const tools = [
  { name: "outline_status", description: "Resolve and show the server-enforced ML KB collection ID.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "list_collections", description: "List Outline collections accessible to the existing service account.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "search_documents", description: "Search documents accessible to the existing service account.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false } },
  { name: "get_document", description: "Get an accessible Outline document by ID.", inputSchema: { type: "object", properties: { documentId: { type: "string" } }, required: ["documentId"], additionalProperties: false } },
  { name: "create_document_ml_kb", description: "Create a document only in ML KB; collection ID is server-controlled.", inputSchema: { type: "object", properties: { title: { type: "string" }, text: { type: "string" }, parentDocumentId: { type: "string" } }, required: ["title"], additionalProperties: false } },
  { name: "update_document_ml_kb", description: "Update a document only after the server confirms it belongs to ML KB.", inputSchema: { type: "object", properties: { documentId: { type: "string" }, title: { type: "string" }, text: { type: "string" } }, required: ["documentId"], additionalProperties: false } },
  { name: "publish_document_ml_kb", description: "Publish an existing ML KB draft after verifying its collection.", inputSchema: { type: "object", properties: { documentId: { type: "string" } }, required: ["documentId"], additionalProperties: false } },
];

function result(value) { return { content: [{ type: "text", text: JSON.stringify(value) }] }; }
function toolError(error) { return { content: [{ type: "text", text: error.message }], isError: true }; }

async function callTool(name, input) {
  switch (name) {
    case "outline_status": { const c = await mlKbCollection(); return result({ collectionId: c.id, name: c.name }); }
    case "list_collections": return result(await outline("collections.list"));
    case "search_documents": return result(await outline("documents.search", { query: input.query }));
    case "get_document": return result(await outline("documents.info", { id: input.documentId }));
    case "create_document_ml_kb": {
      const c = await mlKbCollection();
      if (input.parentDocumentId) requireMlKbDocument(await outline("documents.info", { id: input.parentDocumentId }), c.id);
      const document = await outline("documents.create", createPayload(input, c.id));
      await audit(name, "success", { documentId: document.id, collectionId: c.id });
      return result(document);
    }
    case "update_document_ml_kb": {
      const c = await mlKbCollection();
      requireMlKbDocument(await outline("documents.info", { id: input.documentId }), c.id);
      const document = await outline("documents.update", updatePayload(input));
      await audit(name, "success", { documentId: document.id, collectionId: c.id });
      return result(document);
    }
    case "publish_document_ml_kb": {
      const c = await mlKbCollection();
      const existing = requireMlKbDocument(await outline("documents.info", { id: input.documentId }), c.id);
      if (existing.publishedAt) return result(existing);
      const document = await outline("documents.update", { id: input.documentId, publish: true });
      await audit(name, "success", { documentId: document.id, collectionId: c.id });
      return result(document);
    }
    default: throw new PolicyError(`Tool ${JSON.stringify(name)} is not allowed.`);
  }
}

function send(response, id, payload) {
  response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
}

const server = http.createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/mcp") { response.writeHead(404).end(); return; }
  if (request.headers.authorization !== `Bearer ${clientToken}`) { response.writeHead(401).end(); return; }
  let raw = "";
  for await (const chunk of request) raw += chunk;
  try {
    const rpc = JSON.parse(raw);
    if (rpc.jsonrpc !== "2.0") throw new Error("Invalid JSON-RPC request.");
    if (rpc.method === "initialize") return send(response, rpc.id, { result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "outline-ml-kb", version: "0.1.0" } } });
    if (rpc.method === "notifications/initialized") { response.writeHead(202).end(); return; }
    if (rpc.method === "tools/list") return send(response, rpc.id, { result: { tools } });
    if (rpc.method === "tools/call") {
      try { return send(response, rpc.id, { result: await callTool(rpc.params?.name, rpc.params?.arguments || {}) }); }
      catch (error) {
        await audit(rpc.params?.name || "unknown", error instanceof PolicyError ? "policy_denied" : "error", {
          requestId: typeof rpc.id === "string" || typeof rpc.id === "number" ? String(rpc.id) : undefined,
          targetDocumentId: typeof rpc.params?.arguments?.documentId === "string" ? rpc.params.arguments.documentId : undefined,
        });
        return send(response, rpc.id, { result: toolError(error) });
      }
    }
    return send(response, rpc.id, { error: { code: -32601, message: "Method not found" } });
  } catch (error) { return send(response, null, { error: { code: -32700, message: error.message } }); }
});

server.listen(Number(process.env.MCP_PORT || 8787), "127.0.0.1", () => console.log("Outline ML KB MCP listener started on loopback."));
