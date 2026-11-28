// Write a DNSSEC proof chain for <qtype> <qname> to JSON (used by the fork test).
//   node proof.mjs TXT paypal.com out.json
import { writeFileSync } from "node:fs";
import { proofFor } from "./dnssec.mjs";
const [qtype, qname, out] = process.argv.slice(2);
const { input } = await proofFor(qtype, qname);
writeFileSync(out, JSON.stringify({ rrsets: input.map((i) => i.rrset), sigs: input.map((i) => i.sig) }));
console.log(qname, "->", out, input.length, "rrsets");
