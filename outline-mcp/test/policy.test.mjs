import test from "node:test";
import assert from "node:assert/strict";
import { createPayload, PolicyError, requireMlKbDocument, resolveMlKbCollection, updatePayload } from "../src/policy.mjs";

test("resolves exactly one named collection", () => assert.equal(resolveMlKbCollection([{ id: "a", name: "🤖ML KB" }], "🤖ML KB").id, "a"));
test("rejects missing or ambiguous target collection", () => {
  assert.throws(() => resolveMlKbCollection([], "🤖ML KB"), PolicyError);
  assert.throws(() => resolveMlKbCollection([{ name: "🤖ML KB" }, { name: "🤖ML KB" }], "🤖ML KB"), PolicyError);
});
test("rejects update outside ML KB", () => assert.throws(() => requireMlKbDocument({ collectionId: "other" }, "allowed"), PolicyError));
test("creation overrides any client collection choice", () => assert.deepEqual(createPayload({ title: "x", text: "y", collectionId: "other" }, "allowed"), { title: "x", text: "y", collectionId: "allowed" }));
test("update permits only title/text and server document ID", () => assert.deepEqual(updatePayload({ documentId: "d", text: "new", collectionId: "other" }), { id: "d", text: "new" }));
