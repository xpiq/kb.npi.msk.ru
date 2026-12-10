export class PolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = "PolicyError";
  }
}

export function resolveMlKbCollection(collections, name) {
  const matches = collections.filter((collection) => collection.name === name);
  if (matches.length !== 1) {
    throw new PolicyError(`Expected exactly one accessible collection named ${JSON.stringify(name)}; found ${matches.length}.`);
  }
  return matches[0];
}

export function requireMlKbDocument(document, collectionId) {
  if (!document || document.collectionId !== collectionId) {
    throw new PolicyError("The target document is not in the allowed ML KB collection.");
  }
  return document;
}

export function createPayload(input, collectionId) {
  const { title, text = "", parentDocumentId } = input;
  if (typeof title !== "string" || !title.trim()) {
    throw new PolicyError("title must be a non-empty string.");
  }
  if (typeof text !== "string") throw new PolicyError("text must be a string.");
  if (parentDocumentId !== undefined && typeof parentDocumentId !== "string") {
    throw new PolicyError("parentDocumentId must be a string when supplied.");
  }
  return { title, text, collectionId, ...(parentDocumentId ? { parentDocumentId } : {}) };
}

export function updatePayload(input) {
  const { documentId, title, text } = input;
  if (typeof documentId !== "string" || !documentId) throw new PolicyError("documentId is required.");
  if (title !== undefined && typeof title !== "string") throw new PolicyError("title must be a string.");
  if (text !== undefined && typeof text !== "string") throw new PolicyError("text must be a string.");
  if (title === undefined && text === undefined) throw new PolicyError("Provide title and/or text.");
  return { id: documentId, ...(title !== undefined ? { title } : {}), ...(text !== undefined ? { text } : {}) };
}
