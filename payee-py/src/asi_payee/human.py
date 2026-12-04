"""Proof of human for a .asi name, through Self Agent ID (https://docs.self.xyz/docs/agent-id/overview/).

The Python port of ``getHumanProof`` in ``@asi-names/sdk``: same steps, reasons and fields
(in snake_case). A name counts as human-backed only while all of these hold, read live:

1. the name is registered, unexpired, and has an owner (Ethereum);
2. it holds the ENSIP-25 record that links it to a Self agent (the owner's opt-in);
3. the agent NFT's owner on Celo is the name's owner, so nobody can point a name at someone
   else's proof, and a sold name loses it (the soulbound NFT can't move with the name);
4. the agent has a human proof and the proof is fresh.

A failed read is ``verified: "inconclusive"`` (``read-failed``), never False.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Union

from .reader import AsiReader, RpcError, _dyn_at, _sel, keccak256, namehash
from .verify import ASI_NAME_WRAPPER

#: Self Agent ID registries. Celo Sepolia accepts mock passports only; mainnet real documents only.
SELF_AGENT_REGISTRIES: Dict[str, Dict[str, Any]] = {
    "celo": {"chain_id": 42220, "registry": "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944", "rpc_url": "https://forno.celo.org"},
    "celo-sepolia": {
        "chain_id": 11142220,
        "registry": "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
        "rpc_url": "https://forno.celo-sepolia.celo-testnet.org",
    },
}

HumanProof = Dict[str, Any]

#: The .asi PublicResolver and the first block of the .asi deployment (log scans start here).
ASI_PUBLIC_RESOLVER = "0xf8583956Da77F2f69162056DE9c029D264dC761E"
ASI_START_BLOCK = 26_517_023
_TEXT_CHANGED = "0x" + keccak256(b"TextChanged(bytes32,string,string,string)").hex()


def text_keys_with_prefix(reader: Any, name: str, prefix: str) -> List[str]:
    """Text keys ever set on ``name`` at the .asi PublicResolver that start with ``prefix``.

    Uses ``eth_getLogs`` (the RPC must serve logs from block 26,517,023). A reader without
    ``_rpc`` (a custom Reader) can supply its own ``text_keys_with_prefix``.
    """
    if hasattr(reader, "text_keys_with_prefix"):
        return list(reader.text_keys_with_prefix(name, prefix))
    latest = int(reader._rpc("eth_blockNumber", []), 16)
    node = "0x" + namehash(name).hex()
    keys: List[str] = []
    start = ASI_START_BLOCK
    while start <= latest:
        end = min(start + 49_999, latest)
        logs = reader._rpc("eth_getLogs", [{
            "address": ASI_PUBLIC_RESOLVER, "topics": [_TEXT_CHANGED, node], "fromBlock": hex(start), "toBlock": hex(end),
        }])
        for log in logs:
            key = _dyn_at(bytes.fromhex(log["data"][2:]), 0).decode()
            if key.startswith(prefix) and key not in keys:
                keys.append(key)
        start = end + 1
    return keys


def to_checksum(address: str) -> str:
    """EIP-55 checksum casing."""
    a = address.lower().removeprefix("0x")
    h = keccak256(a.encode()).hex()
    return "0x" + "".join(c.upper() if c.isalpha() and int(h[i], 16) >= 8 else c for i, c in enumerate(a))


def _erc7930(chain_id: int, address: str) -> str:
    ref = chain_id.to_bytes((chain_id.bit_length() + 7) // 8 or 1, "big")
    return "0x" + (b"\x00\x01\x00\x00" + bytes([len(ref)]) + ref + b"\x14").hex() + address.lower().removeprefix("0x")


def self_agent_link_key(agent_id: Union[int, str], network: str = "celo") -> str:
    """The ENSIP-25 text record key that links a .asi name to a Self agent."""
    r = SELF_AGENT_REGISTRIES[network]
    return f"agent-registration[{_erc7930(r['chain_id'], r['registry'])}][{int(agent_id)}]"


def _second_level_label(name: str) -> str:
    return name.split(".")[-2]


def _owner(reader: AsiReader, name: str) -> Optional[str]:
    owner = reader.registry_owner(name)
    if int(owner, 16) and to_checksum(owner) == to_checksum(ASI_NAME_WRAPPER):
        owner = str(reader.wrapper_data(name)["owner"])
    return None if not int(owner, 16) else to_checksum(owner)


def check_human(
    name: str,
    source: Union[str, AsiReader],
    network: str = "celo",
    agent_id: Optional[Union[int, str]] = None,
    celo_rpc_url: Optional[str] = None,
) -> HumanProof:
    """Is ``name`` backed by a passport-verified human right now?

    :param source: a mainnet JSON-RPC URL or an AsiReader
    :param network: "celo" (default, real passports) or "celo-sepolia" (mock passports)
    :param agent_id: the Self agent; default: the one keyed by the name's owner or address record
    :param celo_rpc_url: default: the public Forno RPC for ``network``
    """
    if network not in SELF_AGENT_REGISTRIES:
        raise ValueError(f"unknown Self network {network!r}")
    reg = SELF_AGENT_REGISTRIES[network]
    eth = AsiReader(source) if isinstance(source, str) else source
    celo = AsiReader(celo_rpc_url or reg["rpc_url"], timeout=eth.timeout if isinstance(eth, AsiReader) else 10.0)
    registry = reg["registry"]
    out: HumanProof = {
        "name": name, "verified": False, "reason": "read-failed", "network": network,
        "agent_id": None, "owner": None, "agent_owner": None, "proof_expires_at": None, "link_key": None,
    }

    def done(verified: Union[bool, str], reason: str, detail: Optional[str] = None) -> HumanProof:
        r = {**out, "verified": verified, "reason": reason}
        if detail:
            r["detail"] = detail
        return r

    def call_uint(fn: str, arg: bytes) -> int:
        return int.from_bytes(celo._call(registry, _sel(fn) + arg)[:32], "big")

    try:
        if not name.endswith(".asi") or name.count(".") < 1:
            raise ValueError(f"{name!r} is not a .asi name")
        # 1. The name, against chain time.
        owner = _owner(eth, name)
        out["owner"] = owner
        expiry = eth.name_expires(_second_level_label(name))
        if expiry == 0:
            return done(False, "not-registered")
        if expiry <= eth.now():
            return done(False, "name-expired")
        if owner is None:
            return done(False, "not-registered")

        # 2. The agent, and the name's opt-in link to it.
        if agent_id is not None:
            candidates: List[int] = [int(agent_id)]
        else:
            addr = eth.addr(name, 60)
            keys: List[str] = []
            for a in (owner, addr):
                if a and len(a) == 42 and to_checksum(a) not in keys:
                    keys.append(to_checksum(a))
            candidates = []
            for k in keys:
                aid = call_uint("getAgentId(bytes32)", bytes(12) + bytes.fromhex(k[2:]))
                if aid and aid not in candidates:
                    candidates.append(aid)
            # Linked mode: the agent's key is its own address, not the owner's. The link record
            # names the agent in its key, so find it from the name's record history.
            if not any(eth.text(name, self_agent_link_key(a, network)) is not None for a in candidates):
                prefix = self_agent_link_key(0, network)[: -len("0]")]
                found = [k[len(prefix):-1] for k in text_keys_with_prefix(eth, name, prefix)]
                ids = [int(i) for i in reversed(found) if i.isdigit()]
                candidates = [a for a in dict.fromkeys(ids + candidates) if a]
        if not candidates:
            return done(False, "no-agent")

        linked = None
        for aid in candidates:
            key = self_agent_link_key(aid, network)
            if eth.text(name, key) is not None:
                linked = aid
                out["link_key"] = key
                break
        out["agent_id"] = str(linked if linked is not None else candidates[0])
        if linked is None:
            out["link_key"] = self_agent_link_key(candidates[0], network)
            return done(False, "not-linked")

        # 3. Same owner on both chains. A burned agent's ownerOf reverts.
        aid_word = linked.to_bytes(32, "big")
        try:
            ret = celo._call(registry, _sel("ownerOf(uint256)") + aid_word)
        except RpcError as err:
            if err.is_revert:
                return done(False, "agent-not-found")
            raise
        out["agent_owner"] = to_checksum("0x" + ret[12:32].hex())
        if out["agent_owner"] != owner:
            return done(False, "owner-mismatch")

        # 4. The proof.
        has = call_uint("hasHumanProof(uint256)", aid_word)
        fresh = call_uint("isProofFresh(uint256)", aid_word)
        out["proof_expires_at"] = call_uint("proofExpiresAt(uint256)", aid_word)
        if not has:
            return done(False, "no-human-proof")
        if not fresh:
            return done(False, "proof-expired")
        return done(True, "human-verified")
    except Exception as err:  # an outage or rate limit must never read as "not human"
        return done("inconclusive", "read-failed", str(err))
