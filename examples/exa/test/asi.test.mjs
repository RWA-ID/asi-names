import assert from "node:assert/strict";
import { test } from "node:test";
import { comparePayees, decodeContenthash, findNames } from "../asi.mjs";

test("finds .asi names in a query", () => {
  assert.deepEqual(findNames("who is Hector.asi?"), ["hector.asi"]);
  assert.deepEqual(findNames("pay agent.x402fi.asi, then test.asi."), ["agent.x402fi.asi", "test.asi"]);
  assert.deepEqual(findNames("https://hector.asi.limo/about"), ["hector.asi"]);
  assert.deepEqual(findNames("hector.asi hector.asi"), ["hector.asi"]);
});

test("ignores things that only look like .asi names", () => {
  for (const q of ["asi", ".asi", "hector.asia", "hector.asi.com", "me@hector.asi", "vitalik.eth", "hector.asi-x", ""])
    assert.deepEqual(findNames(q), [], q);
});

test("rejects lookalike characters (Cyrillic e)", () => {
  assert.deepEqual(findNames("h\u0435ctor.asi"), []);
});

test("decodes an IPFS contenthash", () => {
  // the example from ENSIP-7
  assert.equal(
    decodeContenthash("0xe3010170122029f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f"),
    "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4",
  );
  assert.equal(decodeContenthash("0x"), null);
});

const A = "0x924F200B13B25Eef95022a8903CB428cF6371124";
const B = "0x0000000000000000000000000000000000000bad";
const base = (payTo) => ({ network: "eip155:8453", payTo });

test("a payee must be on the name", async () => {
  const onName = async () => A;
  assert.equal((await comparePayees([base(A.toLowerCase())], null, onName)).ok, true);
  assert.equal((await comparePayees([base(B)], null, onName)).ok, false);
  assert.equal((await comparePayees([base(A), base(B)], null, onName)).ok, false, "one bad payee fails the check");
  assert.equal((await comparePayees([base(A), base(B)], `eip155:8453:${B}`, onName)).ok, true, "org.x402.payto adds payees");
  assert.equal((await comparePayees([base(B)], `eip155:1:${B}`, onName)).ok, false, "on that network only");
  assert.equal((await comparePayees([base(A)], null, async () => null)).ok, false);
  assert.equal((await comparePayees([], null, onName)).ok, false);
});
