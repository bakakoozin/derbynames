import assert from "node:assert/strict";
import test from "node:test";
import { makeZip, readZip, zipResponse } from "./zip";

test("l’archive compressée conserve le contenu et indique son poids exact", async () => {
  const data = Buffer.from(JSON.stringify({ clubs: ["Club A"], assets: 0 }));
  const zip = makeZip("derbynames.json", data);
  assert.deepEqual(readZip(zip, "derbynames.json"), data);
  const response = zipResponse(zip, "sauvegarde.zip");
  assert.equal(response.headers.get("content-length"), String(zip.length));
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), zip);
});

test("rejette une archive tronquée, abîmée ou qui ne contient pas l’entrée attendue", () => {
  const content = Buffer.from("Quelques données");
  const original = makeZip("derbynames.json", content);
  const damaged = Buffer.from(original);
  damaged[44] ^= 0xff;
  assert.throws(() => readZip(original.subarray(0, -1), "derbynames.json"));
  assert.throws(() => readZip(damaged, "derbynames.json"));
  assert.throws(() => readZip(original, "mes-donnees.json"));
});
