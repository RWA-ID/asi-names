// Shared DNSSEC prover: RFC 8484 POST transport + current root anchors.
// dnsprovejs 0.5.1 ships only KSK 19036/20326 and a GET transport Cloudflare rejects;
// since the Oct 2026 root KSK rollover the root DNSKEY set is signed by KSK-2024 (38696).
import { DNSProver, DEFAULT_DIGESTS, DEFAULT_ALGORITHMS } from "@ensdomains/dnsprovejs";
import packet from "dns-packet";

const ds = (keyTag, hex) => ({
  name: ".", type: "DS", class: "IN",
  data: { keyTag, algorithm: 8, digestType: 2, digest: Buffer.from(hex, "hex") },
});
export const ROOT_ANCHORS = [
  ds(20326, "E06D44B80B8F1D39A95C0B0D7C65D08458E880409BBC683457104237C7F8EC8D"), // KSK-2017
  ds(38696, "683D2D0ACB8C9B712A1948B27F741219298D0A450D612C483AF444A4C0FB2B16"), // KSK-2024
];

export async function doh(q) {
  const res = await fetch("https://cloudflare-dns.com/dns-query", {
    method: "POST",
    headers: { "content-type": "application/dns-message", accept: "application/dns-message" },
    body: packet.encode(q),
  });
  if (!res.ok) throw new Error(`DoH ${res.status}`);
  return packet.decode(Buffer.from(await res.arrayBuffer()));
}

export const makeProver = () => new DNSProver(doh, DEFAULT_DIGESTS, DEFAULT_ALGORITHMS, ROOT_ANCHORS);

/** ENS RRSetWithSignature[] for qtype/qname, as 0x-hex. */
export async function proofFor(qtype, qname) {
  const r = await makeProver().queryWithProof(qtype, qname);
  const all = r.proofs.concat([r.answer]);
  const hex = (b) => "0x" + Buffer.from(b).toString("hex");
  return { answer: r.answer, input: all.map((p) => ({ rrset: hex(p.toWire()), sig: hex(p.signature.data.signature) })) };
}
